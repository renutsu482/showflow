CREATE TABLE "follow_ups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"lead_id" uuid NOT NULL,
	"due_on" date NOT NULL,
	"due_time" text,
	"note" text,
	"assignee_user_id" uuid,
	"status" text DEFAULT 'open' NOT NULL,
	"closed_at" timestamp with time zone,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "follow_ups_status" CHECK ("follow_ups"."status" in ('open', 'done', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "follow_up_digest_on" date;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_assignee_user_id_users_id_fk" FOREIGN KEY ("assignee_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "follow_ups_one_open" ON "follow_ups" USING btree ("lead_id") WHERE "follow_ups"."status" = 'open';--> statement-breakpoint
CREATE INDEX "follow_ups_due" ON "follow_ups" USING btree ("tenant_id","assignee_user_id","due_on") WHERE "follow_ups"."status" = 'open';--> statement-breakpoint
CREATE INDEX "follow_ups_lead_id_index" ON "follow_ups" USING btree ("lead_id");--> statement-breakpoint

-- Same-tenant references, row level security and grants for the runtime role.
ALTER TABLE follow_ups ADD CONSTRAINT follow_ups_lead_same_tenant_fk
  FOREIGN KEY (tenant_id, lead_id) REFERENCES leads (tenant_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE follow_ups ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON follow_ups
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
--> statement-breakpoint
-- The branch is the one of the request; the policies of leads apply inside the subquery.
CREATE POLICY location_scope ON follow_ups AS RESTRICTIVE
  USING ((SELECT app_allowed_location_ids()) IS NULL
    OR EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id))
  WITH CHECK ((SELECT app_allowed_location_ids()) IS NULL
    OR EXISTS (SELECT 1 FROM leads l WHERE l.id = lead_id));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON follow_ups TO showflow_app;
--> statement-breakpoint

-- Members who get the morning email now: between 7 and 9 o'clock, once a day.
-- Runs across tenants for the worker and returns ids only.
CREATE FUNCTION due_follow_up_digests(p_now timestamptz, p_limit integer)
  RETURNS TABLE (tenant_id uuid, user_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT m.tenant_id, m.user_id
    FROM memberships m,
      LATERAL (SELECT p_now AT TIME ZONE 'Europe/Berlin' AS local) t
    WHERE extract(hour FROM t.local) BETWEEN 7 AND 8
      AND (m.follow_up_digest_on IS NULL OR m.follow_up_digest_on < t.local::date)
      AND EXISTS (
        SELECT 1 FROM follow_ups f
        WHERE f.tenant_id = m.tenant_id AND f.assignee_user_id = m.user_id
          AND f.status = 'open' AND f.due_on <= t.local::date
      )
    LIMIT p_limit
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION due_follow_up_digests(timestamptz, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION due_follow_up_digests(timestamptz, integer) TO showflow_app;
