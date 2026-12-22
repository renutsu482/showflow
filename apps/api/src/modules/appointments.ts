import {
  appointmentBodySchema,
  appointmentsQuerySchema,
  updateAppointmentBodySchema,
  type AppointmentStatus,
  type NotificationKind,
} from '@showflow/shared';
import { and, asc, eq, gte, lt, sql } from 'drizzle-orm';
import { Router } from 'express';

import { writeAudit } from '../audit/audit.js';
import type { Transaction } from '../db/client.js';
import { withContext } from '../db/client.js';
import { appointments, leadEvents, leads, locations, notifications } from '../db/schema.js';
import { QUEUES } from '../jobs/queue.js';
import {
  advancedStatus,
  assertLocation,
  findLead,
  findLocation,
  locationScope,
  personFor,
} from '../leads/service.js';
import { notFound } from '../lib/errors.js';
import { parseId } from '../lib/http.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import type { AppDeps, TenantContext } from '../types.js';

type Lead = typeof leads.$inferSelect;

/** Moves the lead forward when an appointment is booked or took place. */
async function advanceLead(
  tx: Transaction,
  ctx: TenantContext,
  lead: Lead,
  target: 'appointment' | 'visited',
): Promise<void> {
  const next = advancedStatus(lead.status, target);
  if (!next) return;
  await tx.update(leads).set({ status: next }).where(eq(leads.id, lead.id));
  await tx.insert(leadEvents).values({
    tenantId: ctx.tenantId,
    leadId: lead.id,
    type: 'status_changed',
    actorUserId: ctx.userId,
    data: { from: lead.status, to: next, automatic: true },
  });
}

/** A customer email about the appointment, sent by the worker. */
async function queueCustomerMessage(
  tx: Transaction,
  ctx: TenantContext,
  lead: Lead,
  appointmentId: string,
  kind: NotificationKind,
): Promise<{ id: string } | null> {
  if (!lead.email) return null;
  const [row] = await tx
    .insert(notifications)
    .values({
      tenantId: ctx.tenantId,
      leadId: lead.id,
      appointmentId,
      kind,
      channel: 'email',
      recipientUserId: null,
      recipientAddress: lead.email,
    })
    .returning({ id: notifications.id });
  return row ?? null;
}

const STATUS_EVENTS: Record<AppointmentStatus, string> = {
  scheduled: 'appointment_updated',
  completed: 'appointment_completed',
  no_show: 'appointment_no_show',
  cancelled: 'appointment_cancelled',
};

export function appointmentsRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();
  const auth = requireAuth(deps);
  const view = requirePermission(['appointments', 'view'], ['leads', 'view']);
  const edit = requirePermission(['appointments', 'edit']);

  const send = async (tenantId: string, notificationId: string | undefined) => {
    if (!notificationId) return;
    try {
      await deps.jobs.send(
        QUEUES.send,
        { tenantId, notificationId },
        { singletonKey: notificationId },
      );
    } catch (err) {
      // The sweep queues it within minutes.
      deps.logger.error({ err, notificationId }, 'failed to queue notification');
    }
  };

  router.get('/appointments', auth, view, async (req, res) => {
    const ctx = tenantContext(req);
    const q = appointmentsQuerySchema.parse(req.query);
    const rows = await withContext(db, dbContext(ctx), (tx) =>
      tx
        .select({
          id: appointments.id,
          leadId: appointments.leadId,
          locationId: appointments.locationId,
          locationName: locations.name,
          startsAt: appointments.startsAt,
          endsAt: appointments.endsAt,
          status: appointments.status,
          note: appointments.note,
          name: leads.name,
          email: leads.email,
          phone: leads.phone,
          leadStatus: leads.status,
          interest: leads.interest,
        })
        .from(appointments)
        .innerJoin(leads, eq(leads.id, appointments.leadId))
        .innerJoin(locations, eq(locations.id, appointments.locationId))
        .where(
          and(
            eq(appointments.tenantId, ctx.tenantId),
            locationScope(ctx, appointments.locationId),
            q.locationId ? eq(appointments.locationId, q.locationId) : undefined,
            gte(appointments.endsAt, new Date(q.from)),
            lt(appointments.startsAt, new Date(q.to)),
          ),
        )
        .orderBy(asc(appointments.startsAt)),
    );
    res.json({ appointments: rows.map((row) => personFor(ctx, row)) });
  });

  router.post('/appointments', auth, edit, async (req, res) => {
    const ctx = tenantContext(req);
    const body = appointmentBodySchema.parse(req.body);
    assertLocation(ctx, body.locationId);
    const { appointment, notificationId } = await withContext(db, dbContext(ctx), async (tx) => {
      const lead = await findLead(tx, ctx, body.leadId, { lock: true });
      await findLocation(tx, ctx, body.locationId);
      const [created] = await tx
        .insert(appointments)
        .values({
          tenantId: ctx.tenantId,
          leadId: lead.id,
          locationId: body.locationId,
          startsAt: new Date(body.startsAt),
          endsAt: new Date(body.endsAt),
          note: body.note ?? null,
          createdByUserId: ctx.userId,
        })
        .returning();
      if (!created) throw new Error('Failed to create appointment');
      await tx.insert(leadEvents).values({
        tenantId: ctx.tenantId,
        leadId: lead.id,
        type: 'appointment_scheduled',
        actorUserId: ctx.userId,
        data: {
          appointmentId: created.id,
          startsAt: created.startsAt.toISOString(),
          customerNotified: body.notifyCustomer,
        },
      });
      await advanceLead(tx, ctx, lead, 'appointment');
      const message = body.notifyCustomer
        ? await queueCustomerMessage(tx, ctx, lead, created.id, 'appointment_scheduled')
        : null;
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'appointment.created',
        entityType: 'appointment',
        entityId: created.id,
        metadata: { leadId: lead.id, locationId: created.locationId },
      });
      return { appointment: created, notificationId: message?.id };
    });
    await send(ctx.tenantId, notificationId);
    res.status(201).json({ appointment });
  });

  router.patch('/appointments/:id', auth, edit, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const body = updateAppointmentBodySchema.parse(req.body);
    const { appointment, notificationId } = await withContext(db, dbContext(ctx), async (tx) => {
      const [current] = await tx
        .select()
        .from(appointments)
        .where(
          and(
            eq(appointments.tenantId, ctx.tenantId),
            eq(appointments.id, id),
            locationScope(ctx, appointments.locationId),
          ),
        )
        .for('update')
        .limit(1);
      if (!current) throw notFound();
      const lead = await findLead(tx, ctx, current.leadId, { lock: true });
      if (body.locationId && body.locationId !== current.locationId) {
        assertLocation(ctx, body.locationId);
        await findLocation(tx, ctx, body.locationId);
      }

      const startsAt = body.startsAt ? new Date(body.startsAt) : current.startsAt;
      const endsAt = body.endsAt ? new Date(body.endsAt) : current.endsAt;
      const locationId = body.locationId ?? current.locationId;
      const status = body.status ?? current.status;
      const moved =
        startsAt.getTime() !== current.startsAt.getTime() ||
        endsAt.getTime() !== current.endsAt.getTime() ||
        locationId !== current.locationId;
      const cancelled = status === 'cancelled' && current.status !== 'cancelled';
      // The customer only hears about changes to an appointment that still stands.
      const kind: NotificationKind | null = cancelled
        ? 'appointment_cancelled'
        : moved && status === 'scheduled'
          ? 'appointment_updated'
          : null;

      const [updated] = await tx
        .update(appointments)
        .set({
          startsAt,
          endsAt,
          locationId,
          status,
          ...(body.note !== undefined ? { note: body.note } : {}),
          ...(kind ? { sequence: sql`${appointments.sequence} + 1` } : {}),
        })
        .where(eq(appointments.id, id))
        .returning();
      if (!updated) throw notFound();

      if (moved || status !== current.status) {
        await tx.insert(leadEvents).values({
          tenantId: ctx.tenantId,
          leadId: lead.id,
          type: status !== current.status ? STATUS_EVENTS[status] : 'appointment_updated',
          actorUserId: ctx.userId,
          data: {
            appointmentId: id,
            startsAt: startsAt.toISOString(),
            customerNotified: Boolean(kind && body.notifyCustomer),
          },
        });
      }
      if (status === 'completed' && current.status !== 'completed') {
        await advanceLead(tx, ctx, lead, 'visited');
      }
      const message =
        kind && body.notifyCustomer ? await queueCustomerMessage(tx, ctx, lead, id, kind) : null;
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'appointment.updated',
        entityType: 'appointment',
        entityId: id,
        metadata: {
          ...(status !== current.status ? { status: { from: current.status, to: status } } : {}),
          ...(moved ? { moved: true } : {}),
        },
      });
      return { appointment: updated, notificationId: message?.id };
    });
    await send(ctx.tenantId, notificationId);
    res.json({ appointment });
  });

  return router;
}
