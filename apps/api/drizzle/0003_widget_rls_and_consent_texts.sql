-- Widget and leads: cross-tenant integrity, row level security, grants,
-- public form lookup and the first consent text versions.

-- Cross-tenant integrity --------------------------------------------------------

ALTER TABLE forms ADD CONSTRAINT forms_tenant_id_id_unique UNIQUE (tenant_id, id);
--> statement-breakpoint
ALTER TABLE leads ADD CONSTRAINT leads_tenant_id_id_unique UNIQUE (tenant_id, id);
--> statement-breakpoint
ALTER TABLE leads ADD CONSTRAINT leads_form_same_tenant_fk
  FOREIGN KEY (tenant_id, form_id) REFERENCES forms (tenant_id, id)
  ON DELETE SET NULL (form_id);
--> statement-breakpoint
ALTER TABLE leads ADD CONSTRAINT leads_location_same_tenant_fk
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
  ON DELETE SET NULL (location_id);
--> statement-breakpoint
ALTER TABLE leads ADD CONSTRAINT leads_duplicate_same_tenant_fk
  FOREIGN KEY (tenant_id, duplicate_of_lead_id) REFERENCES leads (tenant_id, id)
  ON DELETE SET NULL (duplicate_of_lead_id);
--> statement-breakpoint
ALTER TABLE lead_consents ADD CONSTRAINT lead_consents_lead_same_tenant_fk
  FOREIGN KEY (tenant_id, lead_id) REFERENCES leads (tenant_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE lead_events ADD CONSTRAINT lead_events_lead_same_tenant_fk
  FOREIGN KEY (tenant_id, lead_id) REFERENCES leads (tenant_id, id) ON DELETE CASCADE;
--> statement-breakpoint

-- Row level security -------------------------------------------------------------

ALTER TABLE forms ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON forms
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON leads
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint
ALTER TABLE lead_consents ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON lead_consents
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint
ALTER TABLE lead_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON lead_events
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint

-- Public form lookup, before the tenant is known ------------------------------------
-- The widget only knows the form's public key. This returns the one form and its
-- tenant name; everything else runs in that tenant's RLS context.

CREATE FUNCTION find_widget_form(p_public_key text)
  RETURNS TABLE (
    id uuid,
    tenant_id uuid,
    tenant_name text,
    active boolean,
    allowed_origins text[],
    privacy_policy_url text,
    fields jsonb,
    interest_options text[]
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT f.id, f.tenant_id, t.name, f.active, f.allowed_origins, f.privacy_policy_url,
           f.fields, f.interest_options
    FROM forms f
    JOIN tenants t ON t.id = f.tenant_id
    WHERE f.public_key = p_public_key
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION find_widget_form(text) FROM PUBLIC;
--> statement-breakpoint

-- Grants for the runtime role -------------------------------------------------------

GRANT EXECUTE ON FUNCTION find_widget_form(text) TO showflow_app;
--> statement-breakpoint
GRANT SELECT ON consent_texts TO showflow_app;
--> statement-breakpoint
-- Forms are deactivated, not deleted: leads keep their link to the form.
GRANT SELECT, INSERT, UPDATE ON forms TO showflow_app;
--> statement-breakpoint
-- DELETE is needed for DSGVO erasure; consents and events go with the lead.
GRANT SELECT, INSERT, UPDATE, DELETE ON leads TO showflow_app;
--> statement-breakpoint
-- Consents and lead events are append-only for the app.
GRANT SELECT, INSERT ON lead_consents, lead_events TO showflow_app;
--> statement-breakpoint

-- Consent texts, version 1 ------------------------------------------------------------
-- DRAFTS, NOT LEGALLY REVIEWED ("rechtlich prüfen"). After the legal review,
-- add the approved wording as version 2 in a new migration; never edit these rows.
-- {company} is replaced with the tenant name when the text is shown.

INSERT INTO consent_texts (kind, locale, version, body) VALUES
  ('privacy', 'de', 1,
   'Ich bin damit einverstanden, dass {company} meine Angaben zur Bearbeitung meiner Terminanfrage verarbeitet und mich dazu per E-Mail oder Telefon kontaktiert. Details stehen in der Datenschutzerklärung. Ich kann diese Einwilligung jederzeit widerrufen.'),
  ('privacy', 'en', 1,
   'I agree that {company} processes my details to handle my appointment request and contacts me about it by email or phone. Details are in the privacy policy. I can withdraw this consent at any time.'),
  ('marketing', 'de', 1,
   'Ich möchte von {company} per E-Mail über Angebote und Neuigkeiten informiert werden. Die Abmeldung ist jederzeit möglich.'),
  ('marketing', 'en', 1,
   'I would like to receive offers and news from {company} by email. I can unsubscribe at any time.'),
  ('sms', 'de', 1,
   'Ich möchte von {company} per SMS an meinen Termin erinnert und über den Stand meiner Anfrage informiert werden. Ich kann dies jederzeit widerrufen.'),
  ('sms', 'en', 1,
   'I would like {company} to send me text messages about my appointment and the status of my request. I can withdraw this at any time.');
