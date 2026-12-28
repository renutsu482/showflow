/**
 * Public link in appointment emails: the customer cancels or asks for another time. Like the
 * acknowledge link it opens a page in the web app, and only a click there (POST) changes
 * something. Returns the appointment, never the customer's name or contact data.
 */
import { ackBodySchema, appointmentAnswerSchema, rescheduleBodySchema } from '@showflow/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { Router } from 'express';

import { withContext, type Transaction } from '../db/client.js';
import {
  appointments,
  leadEvents,
  leads,
  locations,
  notifications,
  tenants,
} from '../db/schema.js';
import { today } from '../leads/follow-ups.js';
import { branchAddress } from '../leads/service.js';
import { AppError, badRequest } from '../lib/errors.js';
import { limiter } from '../lib/http.js';
import { hashToken } from '../lib/tokens.js';
import { queueCustomerMessage, sendQueued } from '../notify/appointments.js';
import { escalationRecipients, recipientOf } from '../notify/recipients.js';
import type { AppDeps } from '../types.js';
import { NO_WISH } from './appointments.js';

const invalid = () => new AppError(404, 'invalid_token', 'This link is not valid');

/** More wishes for one appointment than this are a nuisance, not a customer. */
const MAX_WISHES = 10;

/** The appointment behind the link; locked, so two clicks cannot both count. */
async function load(tx: Transaction, appointmentId: string, seen?: string) {
  // Request before appointment, like staff changes and erasure; read again once locked.
  await tx
    .select({ id: leads.id })
    .from(leads)
    .where(
      inArray(
        leads.id,
        tx
          .select({ id: appointments.leadId })
          .from(appointments)
          .where(eq(appointments.id, appointmentId)),
      ),
    )
    .for('update');
  const [row] = await tx
    .select({
      appointment: appointments,
      location: locations,
      tenantName: tenants.name,
      lead: {
        id: leads.id,
        tenantId: leads.tenantId,
        email: leads.email,
        locale: leads.locale,
        anonymizedAt: leads.anonymizedAt,
      },
    })
    .from(appointments)
    .innerJoin(leads, eq(leads.id, appointments.leadId))
    .innerJoin(locations, eq(locations.id, appointments.locationId))
    .innerJoin(tenants, eq(tenants.id, appointments.tenantId))
    .where(eq(appointments.id, appointmentId))
    .for('update', { of: appointments })
    .limit(1);
  if (!row || row.lead.anonymizedAt) throw invalid();
  const { status, startsAt } = row.appointment;
  if (startsAt <= new Date() || status === 'completed' || status === 'no_show') {
    throw new AppError(410, 'expired', 'This appointment is over');
  }
  if (seen && startsAt.getTime() !== new Date(seen).getTime()) {
    throw new AppError(409, 'appointment_moved', 'The appointment has another time now');
  }
  return row;
}
type Loaded = Awaited<ReturnType<typeof load>>;

const summary = ({ appointment, location, tenantName, lead }: Loaded) => ({
  tenantName,
  locationName: location.name,
  address: branchAddress(location),
  timezone: location.timezone,
  country: location.country,
  startsAt: appointment.startsAt,
  endsAt: appointment.endsAt,
  cancelled: appointment.status === 'cancelled',
  wish: appointment.rescheduleRequestedAt
    ? { day: appointment.rescheduleDay, timeWindow: appointment.rescheduleWindow }
    : null,
  locale: lead.locale,
});

/** Tells the branch lead; without one the backup contact and the owners. */
async function queueStaffMessages(
  tx: Transaction,
  { appointment, location, lead }: Loaded,
  kind: 'customer_cancelled' | 'customer_reschedule',
): Promise<string[]> {
  const contact = await recipientOf(tx, location.leadContactMembershipId);
  const recipients = contact
    ? [contact]
    : await escalationRecipients(tx, lead.tenantId, location.backupContactMembershipId);
  if (recipients.length === 0) return [];
  const rows = await tx
    .insert(notifications)
    .values(
      recipients.map((r) => ({
        tenantId: lead.tenantId,
        leadId: lead.id,
        appointmentId: appointment.id,
        kind,
        channel: 'email' as const,
        recipientUserId: r.userId,
        recipientAddress: r.email,
      })),
    )
    .returning({ id: notifications.id });
  return rows.map((r) => r.id);
}

export function appointmentLinkRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();
  const limit = limiter({ windowMinutes: 15, limit: 60 });

  const withAppointment = async <T>(
    { token, startsAt }: { token: string; startsAt?: string },
    run: (tx: Transaction, row: Loaded) => Promise<T>,
  ): Promise<T> => {
    const found = await db.execute<{ tenant_id: string; appointment_id: string }>(
      sql`select tenant_id, appointment_id from find_appointment_link(${hashToken(token)})`,
    );
    const target = found.rows[0];
    if (!target) throw invalid();
    return withContext(db, { tenantId: target.tenant_id }, async (tx) =>
      run(tx, await load(tx, target.appointment_id, startsAt)),
    );
  };

  router.post('/appointment-link/lookup', limit, async (req, res) => {
    const { token } = ackBodySchema.parse(req.body);
    res.json(await withAppointment({ token }, async (_tx, row) => summary(row)));
  });

  router.post('/appointment-link/cancel', limit, async (req, res) => {
    const body = appointmentAnswerSchema.parse(req.body);
    const { row, queued } = await withAppointment(body, async (tx, current) => {
      const { appointment, lead } = current;
      if (appointment.status === 'cancelled') return { row: current, queued: [] };
      const [updated] = await tx
        .update(appointments)
        .set({ status: 'cancelled', sequence: sql`${appointments.sequence} + 1`, ...NO_WISH })
        .where(eq(appointments.id, appointment.id))
        .returning();
      await tx.insert(leadEvents).values({
        tenantId: lead.tenantId,
        leadId: lead.id,
        type: 'appointment_cancelled',
        data: {
          appointmentId: appointment.id,
          startsAt: appointment.startsAt.toISOString(),
          byCustomer: true,
        },
      });
      // The customer's copy takes the entry out of their calendar.
      const copy = await queueCustomerMessage(tx, lead, appointment.id, 'appointment_cancelled');
      const staff = await queueStaffMessages(tx, current, 'customer_cancelled');
      return { row: { ...current, appointment: updated! }, queued: [copy?.id, ...staff] };
    });
    await sendQueued(deps, row.lead.tenantId, queued);
    res.json(summary(row));
  });

  router.post('/appointment-link/reschedule', limit, async (req, res) => {
    const body = rescheduleBodySchema.parse(req.body);
    const { day, timeWindow, message } = body;
    const { row, queued } = await withAppointment(body, async (tx, current) => {
      const { appointment, lead } = current;
      if (appointment.status === 'cancelled') {
        throw new AppError(409, 'appointment_cancelled', 'This appointment is cancelled');
      }
      if (day < today()) {
        throw badRequest('day_in_past', 'The day is in the past');
      }
      if (
        appointment.rescheduleRequestedAt &&
        appointment.rescheduleDay === day &&
        appointment.rescheduleWindow === timeWindow &&
        appointment.rescheduleMessage === message
      ) {
        return { row: current, queued: [] };
      }
      const wishes = await tx.$count(
        leadEvents,
        and(
          eq(leadEvents.leadId, lead.id),
          eq(leadEvents.type, 'appointment_reschedule_requested'),
          sql`${leadEvents.data}->>'appointmentId' = ${appointment.id}`,
        ),
      );
      if (wishes >= MAX_WISHES) throw new AppError(429, 'too_many_requests', 'Too many requests');
      // A message that is still waiting will carry the new wish.
      const waiting = await tx.$count(
        notifications,
        and(
          eq(notifications.appointmentId, appointment.id),
          eq(notifications.kind, 'customer_reschedule'),
          eq(notifications.status, 'queued'),
          eq(notifications.attempts, 0),
        ),
      );
      const [updated] = await tx
        .update(appointments)
        .set({
          rescheduleRequestedAt: new Date(),
          rescheduleDay: day,
          rescheduleWindow: timeWindow,
          rescheduleMessage: message,
        })
        .where(eq(appointments.id, appointment.id))
        .returning();
      await tx.insert(leadEvents).values({
        tenantId: lead.tenantId,
        leadId: lead.id,
        type: 'appointment_reschedule_requested',
        data: { appointmentId: appointment.id, day, timeWindow },
      });
      return {
        row: { ...current, appointment: updated! },
        queued: waiting ? [] : await queueStaffMessages(tx, current, 'customer_reschedule'),
      };
    });
    await sendQueued(deps, row.lead.tenantId, queued);
    res.json(summary(row));
  });

  return router;
}
