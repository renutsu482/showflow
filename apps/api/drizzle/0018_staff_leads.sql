ALTER TABLE "leads" ADD COLUMN "source" text DEFAULT 'widget' NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_source" CHECK ("leads"."source" in ('widget', 'staff'));