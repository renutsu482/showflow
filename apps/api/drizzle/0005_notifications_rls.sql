-- Notifications: same-tenant reference, row level security, lookups for public
-- acknowledge links and the background sweep, and grants for the runtime role.

ALTER TABLE notifications ADD CONSTRAINT notifications_lead_same_tenant_fk
  FOREIGN KEY (tenant_id, lead_id) REFERENCES leads (tenant_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON notifications
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint
-- Partial index for the sweep: leads still waiting for dispatch or escalation.
CREATE INDEX leads_pending_jobs_index ON leads (created_at)
  WHERE dispatched_at IS NULL OR (escalated_at IS NULL AND acknowledged_at IS NULL);
--> statement-breakpoint

-- Public acknowledge link: finds the notification by token hash across tenants.
-- Returns only ids; the API reads everything else inside the tenant context.
CREATE FUNCTION find_ack_notification(p_token_hash text)
  RETURNS TABLE (
    id uuid,
    tenant_id uuid,
    lead_id uuid,
    recipient_user_id uuid,
    expires_at timestamptz
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT n.id, n.tenant_id, n.lead_id, n.recipient_user_id, n.ack_token_expires_at
    FROM notifications n
    WHERE n.ack_token_hash = p_token_hash
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION find_ack_notification(text) FROM PUBLIC;
--> statement-breakpoint

-- Background sweep: jobs that should have run but were not queued (for example
-- when the queue was unreachable right after a lead was stored). Ids only.
CREATE FUNCTION due_lead_jobs(p_grace interval, p_limit integer)
  RETURNS TABLE (job text, tenant_id uuid, id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    (SELECT 'dispatch', l.tenant_id, l.id FROM leads l
      WHERE l.dispatched_at IS NULL AND l.created_at < now() - p_grace
      ORDER BY l.created_at LIMIT p_limit)
    UNION ALL
    (SELECT 'escalate', l.tenant_id, l.id FROM leads l
      WHERE l.escalated_at IS NULL AND l.acknowledged_at IS NULL
        AND l.escalation_due_at < now() - p_grace
      ORDER BY l.escalation_due_at LIMIT p_limit)
    UNION ALL
    (SELECT 'send', n.tenant_id, n.id FROM notifications n
      WHERE n.status = 'queued' AND n.scheduled_for < now() - p_grace
      ORDER BY n.scheduled_for LIMIT p_limit)
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION due_lead_jobs(interval, integer) FROM PUBLIC;
--> statement-breakpoint

GRANT EXECUTE ON FUNCTION find_ack_notification(text) TO showflow_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION due_lead_jobs(interval, integer) TO showflow_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON notifications TO showflow_app;
