ALTER TABLE "forms" ADD COLUMN "thanks" jsonb DEFAULT '{"responseTime":{"de":"","en":""},"showSummary":false,"redirectUrl":""}'::jsonb NOT NULL;
--> statement-breakpoint
DROP FUNCTION find_widget_form(text);
--> statement-breakpoint
CREATE FUNCTION find_widget_form(p_public_key text)
  RETURNS TABLE (
    id uuid,
    tenant_id uuid,
    tenant_name text,
    active boolean,
    allowed_origins text[],
    privacy_policy_url text,
    fields jsonb,
    texts jsonb,
    accent_color text,
    design jsonb,
    thanks jsonb
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT f.id, f.tenant_id, t.name, f.active, f.allowed_origins, f.privacy_policy_url,
           f.fields, f.texts, f.accent_color, f.design, f.thanks
    FROM forms f
    JOIN tenants t ON t.id = f.tenant_id
    WHERE f.public_key = p_public_key
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION find_widget_form(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION find_widget_form(text) TO showflow_app;
