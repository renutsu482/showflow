import {
  followUpBodySchema,
  followUpsQuerySchema,
  updateFollowUpBodySchema,
  uuidSchema,
} from '@showflow/shared';
import { and, asc, count, eq, isNull, lte, not, or, type SQL, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';

import { writeAudit } from '../audit/audit.js';
import type { Transaction } from '../db/client.js';
import { withContext } from '../db/client.js';
import { followUps, leadEvents, leads, locations, users } from '../db/schema.js';
import { assigneeActive, assigneesFor, today } from '../leads/follow-ups.js';
import { findLead, leadDetail, locationScope, personFor } from '../leads/service.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { parseId } from '../lib/http.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import type { AppDeps, TenantContext } from '../types.js';

/** More than this many open follow-ups need a filter, not a longer page. */
const MAX_ROWS = 500;

export function followUpsRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();
  // Both are needed: a follow-up shows the customer of a request.
  const view = [
    requireAuth(deps),
    requirePermission(['leads', 'view']),
    requirePermission(['followups', 'view']),
  ];
  const edit = [...view, requirePermission(['followups', 'edit'])];

  const open = (ctx: TenantContext, ...more: Array<SQL | undefined>) =>
    and(
      eq(followUps.tenantId, ctx.tenantId),
      eq(followUps.status, 'open'),
      isNull(leads.anonymizedAt),
      locationScope(ctx),
      ...more,
    );

  const assertDay = (day: string) => {
    if (day < today()) throw badRequest('due_in_past', 'The day is in the past');
  };

  async function assertAssignee(
    tx: Transaction,
    ctx: TenantContext,
    locationId: string | null,
    userId: string | null | undefined,
  ) {
    if (!userId) return;
    const allowed = await assigneesFor(tx, ctx.tenantId, locationId);
    if (!allowed.some((a) => a.id === userId)) {
      throw badRequest('invalid_assignee', 'This person may not see the request');
    }
  }

  router.get('/follow-ups', ...view, async (req, res) => {
    const ctx = tenantContext(req);
    const q = followUpsQuerySchema.parse(req.query);
    const { rows, total, assignees } = await withContext(db, dbContext(ctx), async (tx) => {
      const where = open(
        ctx,
        q.locationId ? eq(leads.locationId, q.locationId) : undefined,
        q.assignee === 'none'
          ? not(assigneeActive)
          : q.assignee
            ? and(
                eq(followUps.assigneeUserId, q.assignee === 'me' ? ctx.userId : q.assignee),
                assigneeActive,
              )
            : undefined,
      );
      const rows = await tx
        .select({
          id: followUps.id,
          leadId: followUps.leadId,
          dueOn: followUps.dueOn,
          dueTime: followUps.dueTime,
          note: followUps.note,
          assigneeUserId: followUps.assigneeUserId,
          assigneeName: users.name,
          active: assigneeActive,
          name: leads.name,
          email: leads.email,
          phone: leads.phone,
          leadStatus: leads.status,
          locationId: leads.locationId,
          locationName: locations.name,
        })
        .from(followUps)
        .innerJoin(leads, eq(leads.id, followUps.leadId))
        .leftJoin(locations, eq(locations.id, leads.locationId))
        .leftJoin(users, eq(users.id, followUps.assigneeUserId))
        .where(where)
        .orderBy(asc(followUps.dueOn), sql`${followUps.dueTime} nulls last`, asc(followUps.id))
        .limit(MAX_ROWS);
      const [all] = await tx
        .select({ value: count() })
        .from(followUps)
        .innerJoin(leads, eq(leads.id, followUps.leadId))
        .where(where);
      // Choices for the person filter: everyone with an open follow-up the user may see.
      const assignees = await tx
        .selectDistinct({ id: users.id, name: users.name })
        .from(followUps)
        .innerJoin(leads, eq(leads.id, followUps.leadId))
        .innerJoin(users, eq(users.id, followUps.assigneeUserId))
        .where(open(ctx, assigneeActive))
        .orderBy(asc(users.name));
      return { rows, total: all?.value ?? 0, assignees };
    });
    res.json({
      today: today(),
      total,
      assignees,
      followUps: rows.map(({ active, ...row }) => ({
        ...personFor(ctx, row),
        ...(active ? {} : { assigneeUserId: null, assigneeName: null }),
        note: ctx.role.piiAccess ? row.note : null,
      })),
    });
  });

  /** For the navigation: due for me, or without a responsible person. */
  router.get('/follow-ups/due', ...view, async (req, res) => {
    const ctx = tenantContext(req);
    const [row] = await withContext(db, dbContext(ctx), (tx) =>
      tx
        .select({ value: count() })
        .from(followUps)
        .innerJoin(leads, eq(leads.id, followUps.leadId))
        .where(
          open(
            ctx,
            lte(followUps.dueOn, today()),
            or(eq(followUps.assigneeUserId, ctx.userId), not(assigneeActive)),
          ),
        ),
    );
    res.json({ due: row?.value ?? 0 });
  });

  router.get('/follow-ups/assignees', ...edit, async (req, res) => {
    const ctx = tenantContext(req);
    const { leadId } = z.object({ leadId: uuidSchema }).parse(req.query);
    const assignees = await withContext(db, dbContext(ctx), async (tx) => {
      const lead = await findLead(tx, ctx, leadId);
      return assigneesFor(tx, ctx.tenantId, lead.locationId);
    });
    res.json({ assignees });
  });

  router.post('/follow-ups', ...edit, async (req, res) => {
    const ctx = tenantContext(req);
    const body = followUpBodySchema.parse(req.body);
    assertDay(body.dueOn);
    const detail = await withContext(db, dbContext(ctx), async (tx) => {
      // The lock makes "at most one open" hold for two people at the same time.
      const lead = await findLead(tx, ctx, body.leadId, { lock: true });
      const [existing] = await tx
        .select({ id: followUps.id })
        .from(followUps)
        .where(and(eq(followUps.leadId, lead.id), eq(followUps.status, 'open')))
        .limit(1);
      if (existing) throw conflict('follow_up_exists', 'The request has an open follow-up');
      const assigneeUserId = body.assigneeUserId === undefined ? ctx.userId : body.assigneeUserId;
      await assertAssignee(tx, ctx, lead.locationId, assigneeUserId);
      const [created] = await tx
        .insert(followUps)
        .values({
          tenantId: ctx.tenantId,
          leadId: lead.id,
          dueOn: body.dueOn,
          dueTime: body.dueTime ?? null,
          note: body.note || null,
          assigneeUserId,
          createdByUserId: ctx.userId,
        })
        .returning({ id: followUps.id });
      if (!created) throw new Error('Failed to create follow-up');
      await tx.insert(leadEvents).values({
        tenantId: ctx.tenantId,
        leadId: lead.id,
        type: 'follow_up_created',
        actorUserId: ctx.userId,
        data: { dueOn: body.dueOn },
      });
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'follow_up.created',
        entityType: 'follow_up',
        entityId: created.id,
        metadata: { leadId: lead.id },
      });
      return leadDetail(tx, ctx, lead.id);
    });
    res.status(201).json(detail);
  });

  router.patch('/follow-ups/:id', ...edit, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const { status, ...body } = updateFollowUpBodySchema.parse(req.body);
    const detail = await withContext(db, dbContext(ctx), async (tx) => {
      const byId = and(eq(followUps.tenantId, ctx.tenantId), eq(followUps.id, id));
      const [found] = await tx
        .select({ leadId: followUps.leadId })
        .from(followUps)
        .where(byId)
        .limit(1);
      if (!found) throw notFound();
      // Locks the request first, like everything else that closes follow-ups.
      const lead = await findLead(tx, ctx, found.leadId, { lock: true });
      const [current] = await tx.select().from(followUps).where(byId).limit(1);
      if (!current || current.status !== 'open') {
        throw conflict('follow_up_closed', 'The follow-up is already closed');
      }
      if (body.note !== undefined && current.note && !ctx.role.piiAccess) {
        throw forbidden('You cannot see the note that this would replace');
      }
      if (body.dueOn && body.dueOn !== current.dueOn) assertDay(body.dueOn);
      if (body.assigneeUserId !== current.assigneeUserId) {
        await assertAssignee(tx, ctx, lead.locationId, body.assigneeUserId);
      }
      const [updated] = await tx
        .update(followUps)
        .set({
          ...body,
          ...(body.note !== undefined ? { note: body.note || null } : {}),
          ...(status ? { status, closedAt: new Date() } : {}),
        })
        .where(byId)
        .returning();
      if (!updated) throw notFound();
      const moved =
        updated.dueOn !== current.dueOn ||
        updated.dueTime !== current.dueTime ||
        updated.assigneeUserId !== current.assigneeUserId;
      if (status || moved) {
        await tx.insert(leadEvents).values({
          tenantId: ctx.tenantId,
          leadId: lead.id,
          type: status ? 'follow_up_done' : 'follow_up_updated',
          actorUserId: ctx.userId,
          data: { dueOn: updated.dueOn },
        });
      }
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'follow_up.updated',
        entityType: 'follow_up',
        entityId: id,
        metadata: { leadId: lead.id },
      });
      return leadDetail(tx, ctx, lead.id);
    });
    res.json(detail);
  });

  return router;
}
