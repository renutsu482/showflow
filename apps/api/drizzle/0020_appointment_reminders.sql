ALTER TABLE "notifications" DROP CONSTRAINT "notifications_kind";--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "reminders_from" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "reschedule_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "reschedule_day" date;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "reschedule_window" text;--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN "reschedule_message" text;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "reminder_hours" integer[] DEFAULT '{24}' NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_reminder_hours" CHECK (cardinality("locations"."reminder_hours") <= 3);--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_kind" CHECK ("notifications"."kind" in ('new_lead', 'new_lead_copy', 'escalation', 'customer_confirmation', 'appointment_scheduled', 'appointment_updated', 'appointment_cancelled', 'appointment_reminder', 'customer_cancelled', 'customer_reschedule'));--> statement-breakpoint

-- The token column now also holds customer links; those must not acknowledge a request.
CREATE OR REPLACE FUNCTION find_ack_notification(p_token_hash text)
  RETURNS TABLE (
    id uuid,
    tenant_id uuid,
    lead_id uuid,
    recipient_user_id uuid,
    expires_at timestamptz
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT n.id, n.tenant_id, n.lead_id, n.recipient_user_id, n.ack_token_expires_at
    FROM notifications n
    WHERE n.ack_token_hash = p_token_hash AND n.kind IN ('new_lead', 'escalation')
  $$;
--> statement-breakpoint

-- Public link in appointment emails: finds the appointment by token hash. Ids only.
CREATE FUNCTION find_appointment_link(p_token_hash text)
  RETURNS TABLE (tenant_id uuid, appointment_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT n.tenant_id, n.appointment_id
    FROM notifications n
    WHERE n.ack_token_hash = p_token_hash AND n.appointment_id IS NOT NULL
      AND n.kind IN ('appointment_scheduled', 'appointment_updated', 'appointment_reminder')
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION find_appointment_link(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION find_appointment_link(text) TO showflow_app;
--> statement-breakpoint

-- Creates the reminders that are due, across tenants, and returns ids only. Claiming the
-- appointment and storing the message is one statement, so parallel workers and crashes
-- neither repeat nor lose a reminder. One that is over an hour late is skipped.
CREATE FUNCTION queue_appointment_reminders(p_now timestamptz, p_limit integer)
  RETURNS TABLE (tenant_id uuid, id uuid)
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    WITH due AS (
      SELECT a.id
      FROM appointments a
      JOIN locations b ON b.id = a.location_id
      JOIN leads l ON l.id = a.lead_id
      WHERE a.status = 'scheduled' AND a.starts_at > p_now
        AND l.email <> '' AND l.anonymized_at IS NULL AND l.status <> 'cancelled'
        AND EXISTS (
          SELECT 1 FROM unnest(b.reminder_hours) AS h
          WHERE a.starts_at - make_interval(hours => h) <= p_now
            AND a.starts_at - make_interval(hours => h)
              > greatest(a.reminders_from, p_now - interval '1 hour')
        )
        AND EXISTS (
          SELECT 1 FROM notifications n
          WHERE n.appointment_id = a.id AND n.status = 'sent'
            AND n.kind IN ('appointment_scheduled', 'appointment_updated')
        )
      ORDER BY a.starts_at
      LIMIT p_limit
      -- The request too: the message refers to it, and it may be about to be erased.
      FOR UPDATE OF a SKIP LOCKED FOR KEY SHARE OF l SKIP LOCKED
    ), claimed AS (
      UPDATE appointments a SET reminders_from = p_now
      FROM due WHERE a.id = due.id
      RETURNING a.id, a.tenant_id, a.lead_id
    )
    INSERT INTO notifications AS n
      (tenant_id, lead_id, appointment_id, kind, channel, recipient_address)
    SELECT c.tenant_id, c.lead_id, c.id, 'appointment_reminder', 'email', l.email
    FROM claimed c JOIN leads l ON l.id = c.lead_id
    RETURNING n.tenant_id, n.id
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION queue_appointment_reminders(timestamptz, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION queue_appointment_reminders(timestamptz, integer) TO showflow_app;
--> statement-breakpoint
CREATE INDEX appointments_upcoming_index ON appointments (starts_at) WHERE status = 'scheduled';
