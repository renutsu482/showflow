ALTER TABLE "leads" DROP CONSTRAINT "leads_form_id_forms_id_fk";
--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_form_id_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."forms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- A form that received requests cannot be deleted (it is deactivated instead), so leads
-- keep their link to the form. Both foreign keys refuse; the app gets the DELETE grant.
ALTER TABLE leads DROP CONSTRAINT leads_form_same_tenant_fk;
--> statement-breakpoint
ALTER TABLE leads ADD CONSTRAINT leads_form_same_tenant_fk
  FOREIGN KEY (tenant_id, form_id) REFERENCES forms (tenant_id, id);
--> statement-breakpoint
GRANT DELETE ON forms TO showflow_app;
