import {
  CUSTOMER_NOTIFICATION_KINDS,
  LEAD_STATUSES,
  leadNoteBodySchema,
  leadsQuerySchema,
  staffLeadBodySchema,
  updateLeadBodySchema,
  type LeadsQuery,
} from '@showflow/shared';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lt,
  ne,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { Router } from 'express';

import { writeAudit } from '../audit/audit.js';
import { withContext } from '../db/client.js';
import {
  appointments,
  followUps,
  leadConsents,
  leadEvents,
  leads,
  locations,
  notifications,
  sales,
  webhookDeliveries,
} from '../db/schema.js';
import { QUEUES } from '../jobs/queue.js';
import { closeFollowUps, reopenFollowUp } from '../leads/follow-ups.js';
import {
  assertLocation,
  findLead,
  findLocation,
  leadDetail,
  locationScope,
  personFor,
} from '../leads/service.js';
import { AppError, badRequest, forbidden } from '../lib/errors.js';
import { parseId } from '../lib/http.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import { zonedTime } from '../notify/time.js';
import { eraseSales, lockSales } from '../sales/import.js';
import type { AppDeps, TenantContext } from '../types.js';
import { NO_WISH } from './appointments.js';
import { findOriginalLead, toE164 } from '../widget/intake.js';

/** Day boundaries for date filters; the dashboard and lists use German time. */
const FILTER_TIME_ZONE = 'Europe/Berlin';
const BOARD_COLUMN_SIZE = 50;

const STAFF_KINDS = ['new_lead', 'escalation'] as const;

export function dayStart(isoDate: string, offsetDays = 0): Date {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  return zonedTime(y, m, d + offsetDays, 0, 0, FILTER_TIME_ZONE);
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Filters shared by the table and the board. */
function filterConditions(ctx: TenantContext, q: Omit<LeadsQuery, 'status'>): SQL[] {
  const conditions: Array<SQL | undefined> = [
    eq(leads.tenantId, ctx.tenantId),
    isNull(leads.anonymizedAt),
    locationScope(ctx),
    q.locationId ? inArray(leads.locationId, q.locationId) : undefined,
    q.channelType ? inArray(leads.channelType, q.channelType) : undefined,
    q.channel ? eq(leads.channel, q.channel) : undefined,
    q.from ? gte(leads.createdAt, dayStart(q.from)) : undefined,
    q.to ? lt(leads.createdAt, dayStart(q.to, 1)) : undefined,
    q.duplicates === 'exclude' ? isNull(leads.duplicateOfLeadId) : undefined,
    q.ack === 'open' ? and(isNull(leads.acknowledgedAt), ne(leads.status, 'cancelled')) : undefined,
  ];
  if (q.q) {
    const term = `%${escapeLike(q.q)}%`;
    const digits = q.q.replace(/\D/g, '');
    conditions.push(
      or(
        ilike(leads.name, term),
        ilike(leads.email, term),
        // Phone numbers are stored as E.164; match the digits the user typed, without
        // the leading zero of a national number.
        digits.length >= 3 ? ilike(leads.phone, `%${digits.replace(/^0/, '')}%`) : undefined,
      ),
    );
  }
  return conditions.filter((c): c is SQL => c !== undefined);
}

const statusRank = sql`array_position(array[${sql.join(
  LEAD_STATUSES.map((s) => sql`${s}`),
  sql`, `,
)}]::text[], ${leads.status})`;

function orderBy(q: LeadsQuery): SQL[] {
  const dir = q.dir === 'asc' ? asc : desc;
  const primary =
    q.sort === 'name'
      ? dir(sql`lower(${leads.name})`)
      : q.sort === 'status'
        ? dir(statusRank)
        : q.sort === 'preferredDate'
          ? sql`${leads.preferredDate} ${sql.raw(q.dir)} nulls last`
          : dir(leads.createdAt);
  return [primary, desc(leads.createdAt), desc(leads.id)];
}

const listColumns = {
  id: leads.id,
  name: leads.name,
  email: leads.email,
  phone: leads.phone,
  status: leads.status,
  locationId: leads.locationId,
  locationName: locations.name,
  channel: leads.channel,
  channelType: leads.channelType,
  interest: leads.interest,
  preferredDate: leads.preferredDate,
  timeWindow: leads.timeWindow,
  preferredTime: leads.preferredTime,
  duplicateOfLeadId: leads.duplicateOfLeadId,
  acknowledgedAt: leads.acknowledgedAt,
  escalatedAt: leads.escalatedAt,
  createdAt: leads.createdAt,
};

export function leadsRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();
  const auth = requireAuth(deps);
  const view = requirePermission(['leads', 'view']);
  const edit = requirePermission(['leads', 'edit']);

  router.get('/leads', auth, view, async (req, res) => {
    const ctx = tenantContext(req);
    const q = leadsQuerySchema.parse(req.query);
    const where = and(
      ...filterConditions(ctx, q),
      q.status ? inArray(leads.status, q.status) : undefined,
    );
    const result = await withContext(db, dbContext(ctx), async (tx) => {
      const rows = await tx
        .select(listColumns)
        .from(leads)
        .leftJoin(locations, eq(locations.id, leads.locationId))
        .where(where)
        .orderBy(...orderBy(q))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize);
      const [total] = await tx.select({ value: count() }).from(leads).where(where);
      return { rows, total: total?.value ?? 0 };
    });
    res.json({
      leads: result.rows.map((row) => personFor(ctx, row)),
      total: result.total,
      page: q.page,
      pageSize: q.pageSize,
    });
  });

  /** Kanban: the newest leads per status and the count of each column. */
  router.get('/leads/board', auth, view, async (req, res) => {
    const ctx = tenantContext(req);
    const q = leadsQuerySchema.parse(req.query);
    const base = filterConditions(ctx, q);
    const statuses = q.status ?? [...LEAD_STATUSES];
    const columns = await withContext(db, dbContext(ctx), async (tx) => {
      const counts = await tx
        .select({ status: leads.status, value: count() })
        .from(leads)
        .where(and(...base, inArray(leads.status, statuses)))
        .groupBy(leads.status);
      const result = [];
      for (const status of statuses) {
        const rows = await tx
          .select(listColumns)
          .from(leads)
          .leftJoin(locations, eq(locations.id, leads.locationId))
          .where(and(...base, eq(leads.status, status)))
          .orderBy(desc(leads.createdAt), desc(leads.id))
          .limit(BOARD_COLUMN_SIZE);
        result.push({
          status,
          total: counts.find((c) => c.status === status)?.value ?? 0,
          leads: rows.map((row) => personFor(ctx, row)),
        });
      }
      return result;
    });
    res.json({ columns });
  });

  /**
   * A customer who phoned or walked in. Stored as dispatched and acknowledged, so that the
   * worker tells nobody and never escalates; without consents and webhooks.
   */
  router.post('/leads', auth, edit, async (req, res) => {
    const ctx = tenantContext(req);
    // Who may not see personal data may not enter it either.
    if (!ctx.role.piiAccess) throw forbidden();
    const body = staffLeadBodySchema.parse(req.body);
    assertLocation(ctx, body.locationId);
    const invalid = (path: string, message: string) =>
      badRequest('validation_error', 'Invalid request', [{ path, message }]);
    const now = new Date();
    const since = new Date(now.getTime() - deps.env.DUPLICATE_WINDOW_DAYS * 86_400_000);

    // Without the user's branch restriction: a customer known to another branch is a
    // duplicate too, as with the widget.
    const { phone, originalId } = await withContext(db, { tenantId: ctx.tenantId }, async (tx) => {
      const location = await findLocation(tx, ctx, body.locationId).catch((err: unknown) => {
        if (err instanceof AppError && err.status === 404) {
          throw invalid('locationId', 'Unknown location');
        }
        throw err;
      });
      const phone = body.phone ? toE164(body.phone, location.country) : '';
      if (phone === null) throw invalid('phone', 'Invalid phone number');
      const contact = { email: body.email, phone };
      return { phone, originalId: await findOriginalLead(tx, ctx.tenantId, contact, since) };
    });

    const detail = await withContext(db, dbContext(ctx), async (tx) => {
      const [lead] = await tx
        .insert(leads)
        .values({
          tenantId: ctx.tenantId,
          locationId: body.locationId,
          source: 'staff',
          name: body.name,
          email: body.email,
          phone,
          interest: body.interest,
          locale: 'de',
          channel: body.source,
          channelType: 'direct',
          status: 'contacted',
          duplicateOfLeadId: originalId,
          dispatchedAt: now,
          acknowledgedAt: now,
          acknowledgedByUserId: ctx.userId,
        })
        .returning({ id: leads.id });
      if (!lead) throw new Error('Failed to create lead');

      const event = (type: string, data: Record<string, unknown>) => ({
        tenantId: ctx.tenantId,
        leadId: lead.id,
        type,
        actorUserId: ctx.userId,
        data,
      });
      await tx
        .insert(leadEvents)
        .values([
          event('created', { source: 'staff' }),
          ...(originalId ? [event('duplicate_detected', { duplicateOfLeadId: originalId })] : []),
          ...(body.note ? [event('note', { text: body.note })] : []),
        ]);
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'lead.created',
        entityType: 'lead',
        entityId: lead.id,
        metadata: { locationId: body.locationId },
      });
      return leadDetail(tx, ctx, lead.id);
    });
    res.status(201).json(detail);
  });

  router.get('/leads/:id', auth, view, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    res.json(await withContext(db, dbContext(ctx), (tx) => leadDetail(tx, ctx, id)));
  });

  router.patch('/leads/:id', auth, edit, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const body = updateLeadBodySchema.parse(req.body);

    const { detail, redispatch } = await withContext(db, dbContext(ctx), async (tx) => {
      const lead = await findLead(tx, ctx, id, { lock: true });
      const changes: Partial<typeof leads.$inferInsert> = {};
      const audit: Record<string, unknown> = {};
      let redispatch = false;

      if (body.status && body.status !== lead.status) {
        changes.status = body.status;
        if (body.status === 'sale' || body.status === 'cancelled') {
          await closeFollowUps(tx, ctx.tenantId, [lead.id]);
        } else if (lead.status === 'sale' || lead.status === 'cancelled') {
          await reopenFollowUp(tx, ctx.tenantId, lead.id);
        }
        audit.status = { from: lead.status, to: body.status };
        await tx.insert(leadEvents).values({
          tenantId: ctx.tenantId,
          leadId: lead.id,
          type: 'status_changed',
          actorUserId: ctx.userId,
          data: {
            from: lead.status,
            to: body.status,
            ...(body.status === 'cancelled' && body.reason ? { reason: body.reason } : {}),
          },
        });
      }

      if (body.locationId && body.locationId !== lead.locationId) {
        assertLocation(ctx, body.locationId);
        await findLocation(tx, ctx, body.locationId);
        changes.locationId = body.locationId;
        audit.locationId = { from: lead.locationId, to: body.locationId };
        await tx.insert(leadEvents).values({
          tenantId: ctx.tenantId,
          leadId: lead.id,
          type: 'location_changed',
          actorUserId: ctx.userId,
          data: { from: lead.locationId, to: body.locationId },
        });
        // Nobody took care of it yet: the new branch is notified and the escalation
        // starts over. Messages to the old branch that are still waiting are dropped.
        if (!lead.acknowledgedAt) {
          await tx
            .update(notifications)
            .set({ status: 'cancelled' })
            .where(
              and(
                eq(notifications.leadId, lead.id),
                eq(notifications.status, 'queued'),
                inArray(notifications.kind, [...STAFF_KINDS]),
              ),
            );
          Object.assign(changes, { dispatchedAt: null, escalationDueAt: null, escalatedAt: null });
          redispatch = true;
        }
      }

      if (body.interest !== undefined && body.interest !== lead.interest) {
        changes.interest = body.interest;
        audit.interest = true;
      }

      if (Object.keys(changes).length > 0) {
        await tx.update(leads).set(changes).where(eq(leads.id, lead.id));
        await writeAudit(tx, req.auditContext, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'lead.updated',
          entityType: 'lead',
          entityId: lead.id,
          metadata: audit,
        });
      }
      return { detail: await leadDetail(tx, ctx, id), redispatch };
    });

    if (redispatch) {
      try {
        await deps.jobs.send(
          QUEUES.dispatch,
          { tenantId: ctx.tenantId, leadId: id },
          { singletonKey: id },
        );
      } catch (err) {
        // The sweep queues it within minutes.
        deps.logger.error({ err, leadId: id }, 'failed to queue lead dispatch');
      }
    }
    res.json(detail);
  });

  router.post('/leads/:id/notes', auth, edit, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const { text } = leadNoteBodySchema.parse(req.body);
    const detail = await withContext(db, dbContext(ctx), async (tx) => {
      const lead = await findLead(tx, ctx, id);
      await tx.insert(leadEvents).values({
        tenantId: ctx.tenantId,
        leadId: lead.id,
        type: 'note',
        actorUserId: ctx.userId,
        data: { text },
      });
      return leadDetail(tx, ctx, id);
    });
    res.status(201).json(detail);
  });

  /** Same as the link in the notification: stops the escalation. */
  router.post('/leads/:id/acknowledge', auth, edit, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const detail = await withContext(db, dbContext(ctx), async (tx) => {
      const lead = await findLead(tx, ctx, id, { lock: true });
      if (!lead.acknowledgedAt) {
        await tx
          .update(leads)
          .set({ acknowledgedAt: new Date(), acknowledgedByUserId: ctx.userId })
          .where(eq(leads.id, lead.id));
        await tx.insert(leadEvents).values({
          tenantId: ctx.tenantId,
          leadId: lead.id,
          type: 'acknowledged',
          actorUserId: ctx.userId,
          data: { via: 'app' },
        });
      }
      return leadDetail(tx, ctx, id);
    });
    res.json(detail);
  });

  // --- DSGVO: export and erasure (owners only) ---------------------------------------

  const ownerOnly = (ctx: TenantContext) => {
    if (ctx.role.key !== 'owner') throw forbidden('Only owners can export or delete leads');
  };

  router.get('/leads/:id/export', auth, async (req, res) => {
    const ctx = tenantContext(req);
    ownerOnly(ctx);
    const id = parseId(req.params.id);
    const data = await withContext(db, dbContext(ctx), async (tx) => {
      const lead = await findLead(tx, ctx, id);
      const consents = await tx.select().from(leadConsents).where(eq(leadConsents.leadId, id));
      const events = await tx
        .select()
        .from(leadEvents)
        .where(eq(leadEvents.leadId, id))
        .orderBy(asc(leadEvents.createdAt));
      const sent = await tx
        .select({
          kind: notifications.kind,
          channel: notifications.channel,
          recipientAddress: notifications.recipientAddress,
          status: notifications.status,
          sentAt: notifications.sentAt,
          createdAt: notifications.createdAt,
        })
        .from(notifications)
        .where(
          and(
            eq(notifications.leadId, id),
            inArray(notifications.kind, [...CUSTOMER_NOTIFICATION_KINDS]),
          ),
        )
        .orderBy(asc(notifications.createdAt));
      const booked = await tx
        .select()
        .from(appointments)
        .where(eq(appointments.leadId, id))
        .orderBy(asc(appointments.startsAt));
      const planned = await tx
        .select()
        .from(followUps)
        .where(eq(followUps.leadId, id))
        .orderBy(asc(followUps.createdAt));
      const bought = await tx
        .select({
          orderNo: sales.orderRef,
          amountCents: sales.amountCents,
          soldOn: sales.soldOn,
          cancelled: sales.cancelled,
        })
        .from(sales)
        .where(and(eq(sales.tenantId, ctx.tenantId), eq(sales.leadId, id)))
        .orderBy(asc(sales.soldOn));
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'lead.exported',
        entityType: 'lead',
        entityId: id,
        metadata: {},
      });
      const { tenantId: _t, ...person } = lead;
      return {
        exportedAt: new Date().toISOString(),
        lead: person,
        consents: consents.map(({ tenantId: _c, ...c }) => c),
        events: events.map(({ tenantId: _e, ...e }) => e),
        messagesToCustomer: sent,
        appointments: booked.map(({ tenantId: _a, ...a }) => a),
        followUps: planned.map(({ tenantId: _f, ...f }) => f),
        sales: bought,
      };
    });
    res.setHeader('Content-Disposition', `attachment; filename="anfrage-${id}.json"`).json(data);
  });

  /**
   * Erasure by anonymization: personal data is removed for good, the row stays
   * with channel, status and dates so reports keep their numbers.
   */
  router.delete('/leads/:id', auth, async (req, res) => {
    const ctx = tenantContext(req);
    ownerOnly(ctx);
    const id = parseId(req.params.id);
    await withContext(db, dbContext(ctx), async (tx) => {
      // Before the request: an import takes the locks in this order too.
      await lockSales(tx, ctx.tenantId);
      await findLead(tx, ctx, id, { lock: true });
      await tx
        .update(leads)
        .set({
          name: '',
          email: '',
          phone: '',
          // Staff type it freely.
          interest: null,
          answers: [],
          referrer: null,
          landingPage: null,
          gclid: null,
          fbclid: null,
          utmContent: null,
          utmTerm: null,
          anonymizedAt: new Date(),
        })
        .where(eq(leads.id, id));
      await tx
        .update(leadEvents)
        .set({
          data: sql`case when ${leadEvents.type} = 'note' then '{}'::jsonb else ${leadEvents.data} - 'reason' end`,
        })
        .where(eq(leadEvents.leadId, id));
      await tx
        .update(leadConsents)
        .set({ ip: null, userAgent: null })
        .where(eq(leadConsents.leadId, id));
      await eraseSales(tx, ctx.tenantId, id);
      await tx
        .update(appointments)
        .set({ note: null, ...NO_WISH })
        .where(eq(appointments.leadId, id));
      await closeFollowUps(tx, ctx.tenantId, [id]);
      await tx.update(followUps).set({ note: null }).where(eq(followUps.leadId, id));
      await tx
        .update(notifications)
        .set({ recipientAddress: '', lastError: null, ackTokenHash: null })
        .where(
          and(
            eq(notifications.leadId, id),
            inArray(notifications.kind, [...CUSTOMER_NOTIFICATION_KINDS]),
          ),
        );
      await tx
        .update(notifications)
        .set({ status: 'cancelled' })
        .where(and(eq(notifications.leadId, id), eq(notifications.status, 'queued')));
      await tx
        .update(webhookDeliveries)
        .set({ status: 'cancelled', finishedAt: new Date() })
        .where(and(eq(webhookDeliveries.leadId, id), eq(webhookDeliveries.status, 'queued')));
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'lead.anonymized',
        entityType: 'lead',
        entityId: id,
        metadata: {},
      });
    });
    res.status(204).end();
  });

  return router;
}
