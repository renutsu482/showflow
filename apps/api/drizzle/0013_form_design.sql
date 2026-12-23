ALTER TABLE "forms" ADD COLUMN "design" jsonb DEFAULT '{"width":640,"fieldSize":"medium","spacing":"normal","radius":4,"font":"sans","fontSize":14,"labels":"top","button":"left","border":true,"background":"#FFFFFF","text":"#333333","fieldBackground":"#FFFFFF","fieldBorder":"#EBEBEB"}'::jsonb NOT NULL;
--> statement-breakpoint
-- Email and phone shared a row when they were neighbours; every other field had its own.
UPDATE forms f SET fields = (
  SELECT jsonb_agg(
    x.field || jsonb_build_object(
      'width', CASE
        WHEN x.type IN ('email', 'phone')
          AND (x.previous IN ('email', 'phone') OR x.next IN ('email', 'phone')) THEN 'half'
        ELSE 'full'
      END,
      'placeholder', '{"de":"","en":""}'::jsonb
    ) ORDER BY x.position
  )
  FROM (
    SELECT e.field, e.position, e.field ->> 'type' AS type,
      lag(e.field ->> 'type') OVER (ORDER BY e.position) AS previous,
      lead(e.field ->> 'type') OVER (ORDER BY e.position) AS next
    FROM jsonb_array_elements(f.fields) WITH ORDINALITY AS e (field, position)
  ) AS x
);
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
    design jsonb
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT f.id, f.tenant_id, t.name, f.active, f.allowed_origins, f.privacy_policy_url,
           f.fields, f.texts, f.accent_color, f.design
    FROM forms f
    JOIN tenants t ON t.id = f.tenant_id
    WHERE f.public_key = p_public_key
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION find_widget_form(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION find_widget_form(text) TO showflow_app;
