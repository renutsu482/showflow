-- Row level security, runtime role grants and cross-tenant integrity.
--
-- Roles:
--   * The migration role owns the tables and is used by migrations and admin CLI
--     scripts only. As table owner it is not subject to RLS (RLS is enabled, not
--     forced), so admin tooling can work across tenants.
--   * showflow_app is the runtime role of the API. It is not the owner, not a
--     superuser and has no BYPASSRLS, so every tenant-scoped query is filtered.
--     Login and password are set by infrastructure (docker/postgres/init in dev).
--
-- Request context is passed per transaction with
--   select set_config('app.tenant_id', '<uuid>', true), set_config('app.user_id', '<uuid>', true)

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'showflow_app') THEN
    CREATE ROLE showflow_app NOLOGIN;
  END IF;
END
$$;
--> statement-breakpoint

CREATE FUNCTION app_current_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE FUNCTION app_current_user_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
--> statement-breakpoint

-- Cross-tenant integrity: references between tenant-scoped rows must stay
-- inside one tenant, even if the API had a bug.
ALTER TABLE roles ADD CONSTRAINT roles_tenant_id_id_unique UNIQUE (tenant_id, id);
--> statement-breakpoint
ALTER TABLE memberships ADD CONSTRAINT memberships_tenant_id_id_unique UNIQUE (tenant_id, id);
--> statement-breakpoint
ALTER TABLE locations ADD CONSTRAINT locations_tenant_id_id_unique UNIQUE (tenant_id, id);
--> statement-breakpoint
ALTER TABLE memberships ADD CONSTRAINT memberships_role_same_tenant_fk
  FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id) ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE invitations ADD CONSTRAINT invitations_role_same_tenant_fk
  FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE user_location_scopes ADD CONSTRAINT user_location_scopes_membership_same_tenant_fk
  FOREIGN KEY (tenant_id, membership_id) REFERENCES memberships (tenant_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE user_location_scopes ADD CONSTRAINT user_location_scopes_location_same_tenant_fk
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE locations ADD CONSTRAINT locations_lead_contact_same_tenant_fk
  FOREIGN KEY (tenant_id, lead_contact_membership_id) REFERENCES memberships (tenant_id, id)
  ON DELETE SET NULL (lead_contact_membership_id);
--> statement-breakpoint
ALTER TABLE locations ADD CONSTRAINT locations_backup_contact_same_tenant_fk
  FOREIGN KEY (tenant_id, backup_contact_membership_id) REFERENCES memberships (tenant_id, id)
  ON DELETE SET NULL (backup_contact_membership_id);
--> statement-breakpoint

-- Row level security -----------------------------------------------------------

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenants_select ON tenants FOR SELECT
  USING (
    id = app_current_tenant_id()
    OR EXISTS (
      SELECT 1 FROM memberships m
      WHERE m.tenant_id = tenants.id AND m.user_id = app_current_user_id()
    )
  );
--> statement-breakpoint
CREATE POLICY tenants_update ON tenants FOR UPDATE
  USING (id = app_current_tenant_id())
  WITH CHECK (id = app_current_tenant_id());
--> statement-breakpoint

ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON roles
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON memberships
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint
-- A signed-in user may list their own memberships across tenants (tenant switcher).
-- Because of this, queries on memberships must always filter by tenant_id explicitly.
CREATE POLICY own_memberships ON memberships FOR SELECT
  USING (user_id = app_current_user_id());
--> statement-breakpoint

ALTER TABLE locations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON locations
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint

ALTER TABLE user_location_scopes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON user_location_scopes
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint

ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON invitations
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY audit_logs_select ON audit_logs FOR SELECT
  USING (tenant_id = app_current_tenant_id());
--> statement-breakpoint
-- Events without a tenant (failed login, password reset) are write-only for the app.
CREATE POLICY audit_logs_insert ON audit_logs FOR INSERT
  WITH CHECK (tenant_id IS NULL OR tenant_id = app_current_tenant_id());
--> statement-breakpoint

-- Invitation lookup by token, before the tenant is known -----------------------

CREATE FUNCTION find_invitation_by_token_hash(p_token_hash text)
  RETURNS TABLE (
    id uuid,
    tenant_id uuid,
    tenant_name text,
    email text,
    role_id uuid,
    role_key text,
    role_name text,
    location_ids uuid[],
    locale text,
    expires_at timestamptz,
    accepted_at timestamptz,
    revoked_at timestamptz
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT i.id, i.tenant_id, t.name, i.email, i.role_id, r.key, r.name, i.location_ids,
           i.locale, i.expires_at, i.accepted_at, i.revoked_at
    FROM invitations i
    JOIN tenants t ON t.id = i.tenant_id
    JOIN roles r ON r.id = i.role_id
    WHERE i.token_hash = p_token_hash
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION find_invitation_by_token_hash(text) FROM PUBLIC;
--> statement-breakpoint

-- Grants for the runtime role ----------------------------------------------------
-- Granted explicitly per table; there are no default privileges, so every new
-- table needs its own grant in its migration.

GRANT USAGE ON SCHEMA public TO showflow_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_current_tenant_id(), app_current_user_id() TO showflow_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION find_invitation_by_token_hash(text) TO showflow_app;
--> statement-breakpoint
-- Tenants are created by the admin CLI only.
GRANT SELECT, UPDATE ON tenants TO showflow_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON users, sessions, password_reset_tokens TO showflow_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE
  ON roles, memberships, locations, user_location_scopes, invitations
  TO showflow_app;
--> statement-breakpoint
-- The audit log is append-only for the app.
GRANT SELECT, INSERT ON audit_logs TO showflow_app;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE audit_logs_id_seq TO showflow_app;
