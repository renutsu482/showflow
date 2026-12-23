-- Forms: the on/off settings and interest options become one ordered field list.

ALTER TABLE "forms" ADD COLUMN "texts" jsonb NOT NULL
  DEFAULT '{"title":{"de":"","en":""},"intro":{"de":"","en":""},"button":{"de":"","en":""},"thanksTitle":{"de":"","en":""},"thanksText":{"de":"","en":""}}';
--> statement-breakpoint
ALTER TABLE "forms" ALTER COLUMN "texts" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "forms" ADD COLUMN "accent_color" text DEFAULT '#1E5A47' NOT NULL;
--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "answers" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
-- Same order as the widget showed so far. Fields that were switched off are left out;
-- empty labels mean the widget's standard text.
UPDATE forms f SET fields = (
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', x.id,
      'type', x.id,
      'label', '{"de":"","en":""}'::jsonb,
      'help', '{"de":"","en":""}'::jsonb,
      'required', x.required,
      'options', x.options
    ) ORDER BY x.position
  )
  FROM (VALUES
    (1, 'locationId', true, true, '[]'::jsonb),
    (2, 'preferredDate', (f.fields #>> '{preferredDate,enabled}')::boolean,
      (f.fields #>> '{preferredDate,required}')::boolean, '[]'::jsonb),
    (3, 'interest',
      (f.fields #>> '{interest,enabled}')::boolean AND cardinality(f.interest_options) > 0,
      (f.fields #>> '{interest,required}')::boolean,
      (SELECT coalesce(jsonb_agg(jsonb_build_object('de', o.value, 'en', '') ORDER BY o.position), '[]'::jsonb)
        FROM unnest(f.interest_options) WITH ORDINALITY AS o (value, position))),
    (4, 'name', true, true, '[]'::jsonb),
    (5, 'email', true, true, '[]'::jsonb),
    (6, 'phone', true, true, '[]'::jsonb)
  ) AS x (position, id, enabled, required, options)
  WHERE x.enabled
);
--> statement-breakpoint
DROP FUNCTION find_widget_form(text);
--> statement-breakpoint
ALTER TABLE "forms" DROP COLUMN "interest_options";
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
    accent_color text
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT f.id, f.tenant_id, t.name, f.active, f.allowed_origins, f.privacy_policy_url,
           f.fields, f.texts, f.accent_color
    FROM forms f
    JOIN tenants t ON t.id = f.tenant_id
    WHERE f.public_key = p_public_key
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION find_widget_form(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION find_widget_form(text) TO showflow_app;
