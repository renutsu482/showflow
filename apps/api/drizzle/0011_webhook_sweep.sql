-- The background sweep also finds webhook deliveries that are due but not queued.
CREATE OR REPLACE FUNCTION due_lead_jobs(p_grace interval, p_limit integer)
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
    UNION ALL
    (SELECT 'webhook', d.tenant_id, d.id FROM webhook_deliveries d
      WHERE d.status = 'queued' AND d.next_attempt_at < now() - p_grace
      ORDER BY d.next_attempt_at LIMIT p_limit)
  $$;
