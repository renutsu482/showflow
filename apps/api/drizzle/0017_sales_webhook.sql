ALTER TABLE "sale_imports" ADD COLUMN "source" text DEFAULT 'csv' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_keys" ADD COLUMN "key_hash" text;--> statement-breakpoint
ALTER TABLE "sales_keys" ADD COLUMN "key_created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sales_keys" ADD CONSTRAINT "sales_keys_keyHash_unique" UNIQUE("key_hash");
--> statement-breakpoint
-- The incoming sales webhook has no session: finds the tenant of a key by its hash.
CREATE FUNCTION find_sales_key(p_key_hash text)
  RETURNS TABLE (tenant_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT k.tenant_id FROM sales_keys k WHERE k.key_hash = p_key_hash
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION find_sales_key(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION find_sales_key(text) TO showflow_app;
