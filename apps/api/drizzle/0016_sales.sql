CREATE TABLE "sale_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" bigint GENERATED ALWAYS AS IDENTITY (sequence name "sale_imports_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" uuid NOT NULL,
	"created_by_user_id" uuid,
	"file_name" text,
	"counts" jsonb NOT NULL,
	"changes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"undone_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"order_ref" text NOT NULL,
	"erased" boolean DEFAULT false NOT NULL,
	"amount_cents" integer NOT NULL,
	"sold_on" date NOT NULL,
	"cancelled" boolean DEFAULT false NOT NULL,
	"lead_id" uuid,
	"match_status" text NOT NULL,
	"matched_by" text,
	"candidate_lead_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"import_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_match_status" CHECK ("sales"."match_status" in ('matched', 'unmatched', 'review')),
	CONSTRAINT "sales_matched_lead" CHECK (("sales"."match_status" = 'matched') = ("sales"."lead_id" is not null)),
	CONSTRAINT "sales_matched_by" CHECK ("sales"."matched_by" is null or "sales"."matched_by" in ('email', 'phone', 'both', 'user')),
	CONSTRAINT "sales_amount" CHECK ("sales"."amount_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sales_keys" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"salt" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sale_imports" ADD CONSTRAINT "sale_imports_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_imports" ADD CONSTRAINT "sale_imports_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_import_id_sale_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."sale_imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_keys" ADD CONSTRAINT "sales_keys_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sale_imports_tenant_id_number_index" ON "sale_imports" USING btree ("tenant_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_tenant_id_order_ref_index" ON "sales" USING btree ("tenant_id","order_ref");--> statement-breakpoint
CREATE INDEX "sales_tenant_id_lead_id_index" ON "sales" USING btree ("tenant_id","lead_id");--> statement-breakpoint
CREATE INDEX "sales_import_id_index" ON "sales" USING btree ("import_id");--> statement-breakpoint
-- Same-tenant references, row level security and grants for the runtime role.
ALTER TABLE sale_imports ADD CONSTRAINT sale_imports_tenant_id_id_unique UNIQUE (tenant_id, id);
--> statement-breakpoint
ALTER TABLE sales ADD CONSTRAINT sales_import_same_tenant_fk
  FOREIGN KEY (tenant_id, import_id) REFERENCES sale_imports (tenant_id, id) ON DELETE SET NULL (import_id);
--> statement-breakpoint
ALTER TABLE sales ADD CONSTRAINT sales_lead_same_tenant_fk
  FOREIGN KEY (tenant_id, lead_id) REFERENCES leads (tenant_id, id);
--> statement-breakpoint
ALTER TABLE sale_imports ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON sale_imports
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON sales
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint
ALTER TABLE sales_keys ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON sales_keys
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON sale_imports, sales_keys TO showflow_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON sales TO showflow_app;
