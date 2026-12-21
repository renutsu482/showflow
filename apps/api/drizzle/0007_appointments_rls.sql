-- Appointments: cross-tenant integrity, row level security, location scope
-- for leads and appointments, and grants for DSGVO anonymization.

ALTER TABLE appointments ADD CONSTRAINT appointments_tenant_id_id_unique UNIQUE (tenant_id, id);
--> statement-breakpoint
ALTER TABLE appointments ADD CONSTRAINT appointments_lead_same_tenant_fk
  FOREIGN KEY (tenant_id, lead_id) REFERENCES leads (tenant_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE appointments ADD CONSTRAINT appointments_location_same_tenant_fk
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id) ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE notifications ADD CONSTRAINT notifications_appointment_same_tenant_fk
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments (tenant_id, id) ON DELETE CASCADE;
--> statement-breakpoint

ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON appointments
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint

-- Locations the current user may see in the current tenant. NULL means all:
-- no user in the context (widget intake, worker) or a role that is not
-- location scoped. A scoped member without scopes gets an empty array.
CREATE FUNCTION app_allowed_location_ids() RETURNS uuid[]
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT CASE
      WHEN app_current_user_id() IS NULL THEN NULL
      WHEN NOT EXISTS (
        SELECT 1 FROM memberships m JOIN roles r ON r.id = m.role_id
        WHERE m.tenant_id = app_current_tenant_id()
          AND m.user_id = app_current_user_id()
          AND r.location_scoped
      ) AND EXISTS (
        SELECT 1 FROM memberships m
        WHERE m.tenant_id = app_current_tenant_id() AND m.user_id = app_current_user_id()
      ) THEN NULL
      ELSE coalesce((
        SELECT array_agg(s.location_id)
        FROM memberships m JOIN user_location_scopes s ON s.membership_id = m.id
        WHERE m.tenant_id = app_current_tenant_id() AND m.user_id = app_current_user_id()
      ), '{}'::uuid[])
    END
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_allowed_location_ids() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_allowed_location_ids() TO showflow_app;
--> statement-breakpoint

-- Restrictive: applies on top of tenant isolation. The scalar subqueries are
-- evaluated once per statement, not per row. The ::uuid[] cast makes ANY take
-- the array value; without it ANY treats the subquery as a row set (uuid = uuid[]).
CREATE POLICY location_scope ON leads AS RESTRICTIVE
  USING ((SELECT app_allowed_location_ids()) IS NULL
    OR location_id = ANY ((SELECT app_allowed_location_ids())::uuid[]))
  WITH CHECK ((SELECT app_allowed_location_ids()) IS NULL
    OR location_id = ANY ((SELECT app_allowed_location_ids())::uuid[]));
--> statement-breakpoint
CREATE POLICY location_scope ON appointments AS RESTRICTIVE
  USING ((SELECT app_allowed_location_ids()) IS NULL
    OR location_id = ANY ((SELECT app_allowed_location_ids())::uuid[]))
  WITH CHECK ((SELECT app_allowed_location_ids()) IS NULL
    OR location_id = ANY ((SELECT app_allowed_location_ids())::uuid[]));
--> statement-breakpoint

CREATE INDEX leads_tenant_status_created_index ON leads (tenant_id, status, created_at);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE ON appointments TO showflow_app;
--> statement-breakpoint
-- Anonymization clears notes and request metadata; nothing else may change.
GRANT UPDATE (data) ON lead_events TO showflow_app;
--> statement-breakpoint
GRANT UPDATE (ip, user_agent) ON lead_consents TO showflow_app;
