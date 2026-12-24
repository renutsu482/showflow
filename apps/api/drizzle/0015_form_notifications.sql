CREATE TABLE "form_recipients" (
	"tenant_id" uuid NOT NULL,
	"form_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "form_recipients_form_id_membership_id_pk" PRIMARY KEY("form_id","membership_id")
);
--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_kind";--> statement-breakpoint
ALTER TABLE "forms" ADD COLUMN "mail" jsonb DEFAULT '{"subject":{"de":"","en":""},"text":{"de":"","en":""}}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "form_recipients" ADD CONSTRAINT "form_recipients_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_recipients" ADD CONSTRAINT "form_recipients_form_id_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_recipients" ADD CONSTRAINT "form_recipients_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "form_recipients_membership_id_index" ON "form_recipients" USING btree ("membership_id");--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_kind" CHECK ("notifications"."kind" in ('new_lead', 'new_lead_copy', 'escalation', 'customer_confirmation', 'appointment_scheduled', 'appointment_updated', 'appointment_cancelled'));
--> statement-breakpoint
-- Same-tenant references, row level security and grants for the runtime role.
ALTER TABLE form_recipients ADD CONSTRAINT form_recipients_form_same_tenant_fk
  FOREIGN KEY (tenant_id, form_id) REFERENCES forms (tenant_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE form_recipients ADD CONSTRAINT form_recipients_membership_same_tenant_fk
  FOREIGN KEY (tenant_id, membership_id) REFERENCES memberships (tenant_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE form_recipients ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON form_recipients
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON form_recipients TO showflow_app;
