/**
 * Job handlers for lead notifications. Every handler runs inside the tenant's row level
 * security context and is idempotent: running a job twice (retry, sweep) does no harm.
 *
 * Flow: lead stored -> dispatch (notifications for the branch lead contact and the customer,
 * escalation time planned) -> send each notification -> escalate at the due time unless
 * someone acknowledged the lead.
 */
import type { NotificationChannel, NotificationKind } from '@showflow/shared';
import {
  CUSTOMER_NOTIFICATION_KINDS,
  DEFAULT_MAIL,
  DEFAULT_THANKS,
  TIME_WINDOW_HOURS,
} from '@showflow/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { Logger } from 'pino';

import { withContext, type Database, type Transaction } from '../db/client.js';
import {
  appointments,
  forms,
  leadEvents,
  leads,
  locations,
  notifications,
  tenants,
  users,
} from '../db/schema.js';
import type { Env } from '../env.js';
import { branchAddress } from '../leads/service.js';
import { generateToken, hashToken } from '../lib/tokens.js';
import type { Mailer } from '../mail/mailer.js';
import { buildIcs } from '../notify/ics.js';
import {
  appointmentEmail,
  copyEmail,
  customerEmail,
  customerReplyEmail,
  type AppointmentMessageKind,
  staffEmail,
  staffSms,
  type BranchInfo,
  type LeadInfo,
} from '../notify/messages.js';
import {
  copyRecipients,
  escalationRecipients,
  mayGetCopy,
  recipientOf,
  type Recipient,
} from '../notify/recipients.js';
import { activeHours, addActiveMinutes, nextActiveTime, zonedTime } from '../notify/time.js';
import type { SmsProvider } from '../sms/provider.js';
import type { WebhookPost } from '../webhooks/post.js';
import { QUEUES, type JobQueue, type LeadJob, type NotificationJob } from './queue.js';

export interface WorkerDeps {
  env: Env;
  db: Database;
  mailer: Mailer;
  sms: SmsProvider;
  jobs: JobQueue;
  postWebhook: WebhookPost;
  logger: Logger;
  now?: () => Date;
}

/** Sends per notification: the first attempt plus the queue's retries. */
export const MAX_SEND_ATTEMPTS = 4;

const now = (deps: WorkerDeps) => (deps.now ? deps.now() : new Date());

interface NewNotification {
  kind: NotificationKind;
  channel: NotificationChannel;
  recipientUserId: string | null;
  recipientAddress: string;
  scheduledFor: Date;
}

/** Email at once, SMS (if the person has a number) at the next active time. */
function staffNotifications(
  kind: NotificationKind,
  people: Recipient[],
  at: Date,
  smsAt: Date,
): NewNotification[] {
  return people.flatMap((p) => [
    {
      kind,
      channel: 'email' as const,
      recipientUserId: p.userId,
      recipientAddress: p.email,
      scheduledFor: at,
    },
    ...(p.phone
      ? [
          {
            kind,
            channel: 'sms' as const,
            recipientUserId: p.userId,
            recipientAddress: p.phone,
            scheduledFor: smsAt,
          },
        ]
      : []),
  ]);
}

async function queueSends(
  deps: WorkerDeps,
  tenantId: string,
  rows: Array<{ id: string; scheduledFor: Date }>,
) {
  for (const row of rows) {
    await deps.jobs.send(
      QUEUES.send,
      { tenantId, notificationId: row.id },
      { startAfter: row.scheduledFor, singletonKey: row.id },
    );
  }
}

async function lockLead(tx: Transaction, leadId: string) {
  const [lead] = await tx.select().from(leads).where(eq(leads.id, leadId)).for('update').limit(1);
  return lead ?? null;
}

async function loadLocation(tx: Transaction, locationId: string | null) {
  if (!locationId) return null;
  const [location] = await tx.select().from(locations).where(eq(locations.id, locationId)).limit(1);
  return location ?? null;
}

/** First notifications of a new lead. */
export async function dispatchLead(deps: WorkerDeps, job: LeadJob): Promise<void> {
  const at = now(deps);
  const result = await withContext(deps.db, { tenantId: job.tenantId }, async (tx) => {
    const lead = await lockLead(tx, job.leadId);
    if (!lead || lead.dispatchedAt) return null;
    const location = await loadLocation(tx, lead.locationId);
    const hours = activeHours(deps.env, location?.timezone ?? 'Europe/Berlin');
    const leadContact = await recipientOf(tx, location?.leadContactMembershipId ?? null);

    // Without a lead contact the backup contact and the owners are told at once; there is
    // nobody to escalate from.
    const people = leadContact
      ? [leadContact]
      : await escalationRecipients(tx, job.tenantId, location?.backupContactMembershipId ?? null);
    const copies = await copyRecipients(tx, lead, people);
    // A lead moved to another branch is dispatched again; the customer was told already.
    const [confirmed] = await tx
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(eq(notifications.leadId, lead.id), eq(notifications.kind, 'customer_confirmation')),
      )
      .limit(1);
    const rows: NewNotification[] = [
      ...staffNotifications('new_lead', people, at, nextActiveTime(at, hours)),
      ...copies.map((r) => ({
        kind: 'new_lead_copy' as const,
        channel: 'email' as const,
        recipientUserId: r.userId,
        recipientAddress: r.email,
        scheduledFor: at,
      })),
      ...(confirmed || !lead.email
        ? []
        : [
            {
              kind: 'customer_confirmation' as const,
              channel: 'email' as const,
              recipientUserId: null,
              recipientAddress: lead.email,
              scheduledFor: at,
            },
          ]),
    ];
    const created =
      rows.length > 0
        ? await tx
            .insert(notifications)
            .values(rows.map((r) => ({ ...r, tenantId: job.tenantId, leadId: lead.id })))
            .returning({ id: notifications.id, scheduledFor: notifications.scheduledFor })
        : [];

    const escalationDueAt =
      leadContact && location ? addActiveMinutes(at, location.escalationMinutes, hours) : null;
    await tx.update(leads).set({ dispatchedAt: at, escalationDueAt }).where(eq(leads.id, lead.id));
    if (!leadContact) {
      await tx.insert(leadEvents).values({
        tenantId: job.tenantId,
        leadId: lead.id,
        type: 'no_lead_contact',
        data: { locationId: lead.locationId },
      });
    }
    return { created, escalationDueAt };
  });
  if (!result) return;

  await queueSends(deps, job.tenantId, result.created);
  if (result.escalationDueAt) {
    await deps.jobs.send(QUEUES.escalate, job, {
      startAfter: result.escalationDueAt,
      singletonKey: job.leadId,
    });
  }
}

/** Notifies backup contact and owners about a lead nobody acknowledged in time. */
export async function escalateLead(deps: WorkerDeps, job: LeadJob): Promise<void> {
  const at = now(deps);
  const created = await withContext(deps.db, { tenantId: job.tenantId }, async (tx) => {
    const lead = await lockLead(tx, job.leadId);
    if (!lead || lead.acknowledgedAt || lead.escalatedAt || !lead.escalationDueAt) return null;
    // Not due yet (the job ran early); the sweep picks it up when it is.
    if (lead.escalationDueAt.getTime() > at.getTime()) return null;
    const location = await loadLocation(tx, lead.locationId);
    const hours = activeHours(deps.env, location?.timezone ?? 'Europe/Berlin');
    const people = await escalationRecipients(
      tx,
      job.tenantId,
      location?.backupContactMembershipId ?? null,
    );
    const rows = staffNotifications('escalation', people, at, nextActiveTime(at, hours));
    const inserted =
      rows.length > 0
        ? await tx
            .insert(notifications)
            .values(rows.map((r) => ({ ...r, tenantId: job.tenantId, leadId: lead.id })))
            .returning({ id: notifications.id, scheduledFor: notifications.scheduledFor })
        : [];
    await tx.update(leads).set({ escalatedAt: at }).where(eq(leads.id, lead.id));
    await tx.insert(leadEvents).values({
      tenantId: job.tenantId,
      leadId: lead.id,
      type: 'escalated',
      data: { recipients: people.length },
    });
    return inserted;
  });
  if (created) await queueSends(deps, job.tenantId, created);
}

/** Start and end of the requested time window, for the calendar attachment. */
function requestedSlot(lead: typeof leads.$inferSelect, timeZone: string) {
  // An exact time in the calendar would look like a booking.
  if (!lead.preferredDate || lead.preferredTime) return null;
  const [y, m, d] = lead.preferredDate.split('-').map(Number) as [number, number, number];
  const [from, to] = lead.timeWindow ? TIME_WINDOW_HOURS[lead.timeWindow] : [9, 18];
  return { start: zonedTime(y, m, d, from, 0, timeZone), end: zonedTime(y, m, d, to, 0, timeZone) };
}

type Prepared =
  | { done: true }
  | {
      done: false;
      notification: typeof notifications.$inferSelect;
      email?: Parameters<Mailer['send']>[0];
      sms?: { to: string; text: string };
    };

/** Sends one notification. Throws on delivery errors so the queue retries. */
export async function sendNotification(deps: WorkerDeps, job: NotificationJob): Promise<void> {
  const at = now(deps);
  const prepared: Prepared = await withContext(
    deps.db,
    { tenantId: job.tenantId },
    async (tx): Promise<Prepared> => {
      const [n] = await tx
        .select()
        .from(notifications)
        .where(eq(notifications.id, job.notificationId))
        .for('update')
        .limit(1);
      if (!n || n.status !== 'queued') return { done: true };
      if (n.scheduledFor.getTime() > at.getTime()) return { done: true };

      const [lead] = await tx.select().from(leads).where(eq(leads.id, n.leadId)).limit(1);
      if (!lead) return { done: true };

      // Staff messages are pointless once someone acknowledged the lead (for example an
      // SMS held back for the night). A copy asks for nothing, so it is sent anyway.
      const toCustomer = CUSTOMER_NOTIFICATION_KINDS.includes(n.kind);
      const isCopy = n.kind === 'new_lead_copy';
      const asksToAcknowledge = n.kind === 'new_lead' || n.kind === 'escalation';
      if (
        lead.anonymizedAt ||
        (asksToAcknowledge && lead.acknowledgedAt) ||
        (isCopy && !(await mayGetCopy(tx, n.tenantId, n.recipientUserId, lead.locationId)))
      ) {
        await tx
          .update(notifications)
          .set({ status: 'cancelled' })
          .where(eq(notifications.id, n.id));
        return { done: true };
      }

      const [tenant] = await tx
        .select({ name: tenants.name })
        .from(tenants)
        .where(eq(tenants.id, n.tenantId))
        .limit(1);
      const [appointment] = n.appointmentId
        ? await tx.select().from(appointments).where(eq(appointments.id, n.appointmentId)).limit(1)
        : [];
      // Outdated: the appointment was cancelled meanwhile (that follows as its own message),
      // the reminder comes too late, or the branch already dealt with the customer's wish.
      const cancelledKind = n.kind === 'appointment_cancelled' || n.kind === 'customer_cancelled';
      if (
        n.appointmentId &&
        (!appointment ||
          (!cancelledKind && appointment.status === 'cancelled') ||
          (n.kind === 'appointment_reminder' &&
            (appointment.status !== 'scheduled' || appointment.startsAt <= at)) ||
          (n.kind === 'customer_reschedule' && !appointment.rescheduleRequestedAt))
      ) {
        await tx
          .update(notifications)
          .set({ status: 'cancelled' })
          .where(eq(notifications.id, n.id));
        return { done: true };
      }
      const location = await loadLocation(tx, appointment?.locationId ?? lead.locationId);
      const timeZone = location?.timezone ?? 'Europe/Berlin';
      const branch: BranchInfo = {
        tenantName: tenant?.name ?? '',
        locationName: location?.name ?? null,
        address: branchAddress(location),
        timeZone,
        country: location?.country ?? 'DE',
      };
      let duplicateOf: Date | null = null;
      if (lead.duplicateOfLeadId) {
        const [first] = await tx
          .select({ createdAt: leads.createdAt })
          .from(leads)
          .where(eq(leads.id, lead.duplicateOfLeadId))
          .limit(1);
        duplicateOf = first?.createdAt ?? null;
      }
      const info: LeadInfo = {
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        preferredDate: lead.preferredDate,
        timeWindow: lead.timeWindow,
        preferredTime: lead.preferredTime,
        interest: lead.interest,
        interestLabel: lead.interestLabel,
        channel: lead.channel,
        createdAt: lead.createdAt,
        duplicateOf,
      };

      if (appointment && n.kind !== 'customer_confirmation' && toCustomer) {
        const cancelled = n.kind === 'appointment_cancelled';
        const ics = buildIcs({
          uid: `appointment-${appointment.id}@showflow`,
          start: appointment.startsAt,
          end: appointment.endsAt,
          stamp: at,
          sequence: appointment.sequence,
          method: cancelled ? 'CANCEL' : 'PUBLISH',
          summary:
            lead.locale === 'de'
              ? `Beratungstermin – ${branch.tenantName}`
              : `Consultation – ${branch.tenantName}`,
          ...(branch.address
            ? { location: `${branch.locationName ?? ''}, ${branch.address}` }
            : {}),
          status: cancelled ? 'CANCELLED' : 'CONFIRMED',
        });
        const token = generateToken();
        await tx
          .update(notifications)
          .set({
            attempts: sql`${notifications.attempts} + 1`,
            ackTokenHash: cancelled ? null : hashToken(token),
          })
          .where(eq(notifications.id, n.id));
        return {
          done: false,
          notification: n,
          email: appointmentEmail({
            url: cancelled ? null : new URL(`/termin?token=${token}`, deps.env.APP_BASE_URL).href,
            kind: n.kind as AppointmentMessageKind,
            locale: lead.locale,
            to: n.recipientAddress,
            name: lead.name,
            start: appointment.startsAt,
            end: appointment.endsAt,
            branch,
            ics,
          }),
        };
      }

      if (n.kind === 'customer_confirmation') {
        const [form] = lead.formId
          ? await tx
              .select({ mail: forms.mail, thanks: forms.thanks })
              .from(forms)
              .where(eq(forms.id, lead.formId))
              .limit(1)
          : [];
        const slot = requestedSlot(lead, timeZone);
        const ics = slot
          ? buildIcs({
              uid: `${lead.id}@showflow`,
              start: slot.start,
              end: slot.end,
              stamp: at,
              summary:
                lead.locale === 'de'
                  ? `Beratungstermin (angefragt) – ${branch.tenantName}`
                  : `Consultation (requested) – ${branch.tenantName}`,
              ...(branch.address
                ? { location: `${branch.locationName ?? ''}, ${branch.address}` }
                : {}),
              status: 'TENTATIVE',
            })
          : null;
        await tx
          .update(notifications)
          .set({ attempts: sql`${notifications.attempts} + 1` })
          .where(eq(notifications.id, n.id));
        return {
          done: false,
          notification: n,
          email: customerEmail({
            locale: lead.locale,
            lead: info,
            branch,
            ics,
            mail: form?.mail ?? DEFAULT_MAIL,
            responseTime: (form?.thanks ?? DEFAULT_THANKS).responseTime,
          }),
        };
      }

      const [recipient] = n.recipientUserId
        ? await tx
            .select({ locale: users.locale })
            .from(users)
            .where(eq(users.id, n.recipientUserId))
            .limit(1)
        : [];
      const locale = recipient?.locale ?? 'de';

      if (isCopy) {
        await tx
          .update(notifications)
          .set({ attempts: sql`${notifications.attempts} + 1` })
          .where(eq(notifications.id, n.id));
        return {
          done: false,
          notification: n,
          email: copyEmail({ to: n.recipientAddress, locale, lead: info, branch }),
        };
      }

      if (appointment && (n.kind === 'customer_cancelled' || n.kind === 'customer_reschedule')) {
        await tx
          .update(notifications)
          .set({ attempts: sql`${notifications.attempts} + 1` })
          .where(eq(notifications.id, n.id));
        return {
          done: false,
          notification: n,
          email: customerReplyEmail({
            to: n.recipientAddress,
            locale,
            kind: n.kind,
            lead: info,
            appointment,
            branch,
            url: new URL(`/leads?lead=${lead.id}`, deps.env.APP_BASE_URL).href,
          }),
        };
      }

      // A fresh acknowledge token per attempt; only its hash is stored.
      const token = generateToken();
      const ackUrl = `${deps.env.APP_BASE_URL.replace(/\/+$/, '')}/ack?token=${token}`;
      await tx
        .update(notifications)
        .set({
          attempts: sql`${notifications.attempts} + 1`,
          ackTokenHash: hashToken(token),
          ackTokenExpiresAt: new Date(at.getTime() + deps.env.ACK_TOKEN_TTL_HOURS * 3_600_000),
        })
        .where(eq(notifications.id, n.id));

      const kind = n.kind === 'escalation' ? 'escalation' : 'new_lead';
      const escalationMinutes = location?.escalationMinutes ?? 0;
      if (n.channel === 'sms') {
        return {
          done: false,
          notification: n,
          sms: {
            to: n.recipientAddress,
            text: staffSms({ locale, kind, branch, ackUrl, escalationMinutes }),
          },
        };
      }
      return {
        done: false,
        notification: n,
        email: staffEmail({
          to: n.recipientAddress,
          locale,
          kind,
          lead: info,
          branch,
          ackUrl,
          escalationMinutes,
        }),
      };
    },
  );
  if (prepared.done) return;
  const n = prepared.notification;

  let providerMessageId: string | null = null;
  try {
    if (prepared.sms) {
      providerMessageId = (await deps.sms.send(prepared.sms)).id;
    } else if (prepared.email) {
      providerMessageId = (await deps.mailer.send(prepared.email))?.id ?? null;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const final = n.attempts + 1 >= MAX_SEND_ATTEMPTS;
    await withContext(deps.db, { tenantId: job.tenantId }, async (tx) => {
      await tx
        .update(notifications)
        .set({ lastError: message.slice(0, 500), ...(final ? { status: 'failed' as const } : {}) })
        .where(eq(notifications.id, n.id));
      if (final) {
        await tx.insert(leadEvents).values({
          tenantId: job.tenantId,
          leadId: n.leadId,
          type: 'notification_failed',
          data: { notificationId: n.id, kind: n.kind, channel: n.channel },
        });
      }
    });
    deps.logger.warn(
      { notificationId: n.id, channel: n.channel, attempt: n.attempts + 1, final, err: message },
      'notification failed',
    );
    if (final) return;
    throw err;
  }

  await withContext(deps.db, { tenantId: job.tenantId }, async (tx) => {
    await tx
      .update(notifications)
      .set({ status: 'sent', sentAt: now(deps), providerMessageId, lastError: null })
      .where(eq(notifications.id, n.id));
    await tx.insert(leadEvents).values({
      tenantId: job.tenantId,
      leadId: n.leadId,
      type: 'notification_sent',
      data: {
        notificationId: n.id,
        kind: n.kind,
        channel: n.channel,
        recipientUserId: n.recipientUserId,
      },
    });
  });
}

/** Creates and queues the appointment reminders that are due now; runs with the sweep. */
export async function queueReminders(deps: WorkerDeps): Promise<void> {
  const result = await deps.db.execute<{ tenant_id: string; id: string }>(
    sql`select tenant_id, id from queue_appointment_reminders(${now(deps).toISOString()}::timestamptz, 200)`,
  );
  for (const row of result.rows) {
    await deps.jobs.send(
      QUEUES.send,
      { tenantId: row.tenant_id, notificationId: row.id },
      { singletonKey: row.id },
    );
  }
}

/** Queues jobs that are overdue but were never queued, or got lost. */
export async function sweep(deps: WorkerDeps): Promise<number> {
  const result = await deps.db.execute<{ job: string; tenant_id: string; id: string }>(
    sql`select job, tenant_id, id from due_lead_jobs(interval '2 minutes', 200)`,
  );
  for (const row of result.rows) {
    if (row.job === 'dispatch' || row.job === 'escalate') {
      await deps.jobs.send(
        row.job === 'dispatch' ? QUEUES.dispatch : QUEUES.escalate,
        { tenantId: row.tenant_id, leadId: row.id },
        { singletonKey: row.id },
      );
    } else if (row.job === 'webhook') {
      await deps.jobs.send(
        QUEUES.webhook,
        { tenantId: row.tenant_id, deliveryId: row.id },
        { singletonKey: row.id },
      );
    } else {
      await deps.jobs.send(
        QUEUES.send,
        { tenantId: row.tenant_id, notificationId: row.id },
        { singletonKey: row.id },
      );
    }
  }
  return result.rows.length;
}
