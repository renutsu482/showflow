import { locationBodySchema, updateLocationBodySchema } from '@showflow/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { Router } from 'express';

import { writeAudit } from '../audit/audit.js';
import { withContext, type Transaction } from '../db/client.js';
import { appointments, locations, memberships } from '../db/schema.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { isForeignKeyViolation, isUniqueViolation, parseId } from '../lib/http.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import type { AppDeps, TenantContext } from '../types.js';

const nameTaken = () => conflict('name_taken', 'A location with this name already exists');

async function assertContacts(
  tx: Transaction,
  ctx: TenantContext,
  ids: Array<string | null | undefined>,
): Promise<void> {
  const wanted = [...new Set(ids.filter((id): id is string => typeof id === 'string'))];
  if (wanted.length === 0) return;
  const found = await tx
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.tenantId, ctx.tenantId), inArray(memberships.id, wanted)));
  if (found.length !== wanted.length) {
    throw badRequest('invalid_contact', 'Contacts must be members of this tenant');
  }
}

/** One person in both roles would leave nobody new to escalate to. */
function assertDistinctContacts(contacts: {
  leadContactMembershipId: string | null;
  backupContactMembershipId: string | null;
}): void {
  if (
    contacts.leadContactMembershipId !== null &&
    contacts.leadContactMembershipId === contacts.backupContactMembershipId
  ) {
    throw badRequest('same_contact', 'Lead and backup contact must be different members');
  }
}

/** Location-scoped members only see their assigned locations. */
function scopeFilter(ctx: TenantContext) {
  const tenant = eq(locations.tenantId, ctx.tenantId);
  if (ctx.locationIds === null) return tenant;
  if (ctx.locationIds.length === 0) return sql`false`;
  return and(tenant, inArray(locations.id, ctx.locationIds));
}

export function locationsRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();
  const auth = requireAuth(deps);

  // Every member may list the locations they have access to (filters, pickers).
  router.get('/locations', auth, async (req, res) => {
    const ctx = tenantContext(req);
    const rows = await withContext(db, dbContext(ctx), (tx) =>
      tx.select().from(locations).where(scopeFilter(ctx)).orderBy(asc(locations.name)),
    );
    res.json({ locations: rows });
  });

  router.get('/locations/:id', auth, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const [row] = await withContext(db, dbContext(ctx), (tx) =>
      tx
        .select()
        .from(locations)
        .where(and(eq(locations.id, id), scopeFilter(ctx)))
        .limit(1),
    );
    if (!row) throw notFound();
    res.json({ location: row });
  });

  router.post('/locations', auth, requirePermission(['settings', 'edit']), async (req, res) => {
    const ctx = tenantContext(req);
    const body = locationBodySchema.parse(req.body);
    assertDistinctContacts(body);
    try {
      const location = await withContext(db, dbContext(ctx), async (tx) => {
        await assertContacts(tx, ctx, [
          body.leadContactMembershipId,
          body.backupContactMembershipId,
        ]);
        const [created] = await tx
          .insert(locations)
          .values({ tenantId: ctx.tenantId, ...body })
          .returning();
        if (!created) throw new Error('Failed to create location');
        await writeAudit(tx, req.auditContext, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'location.created',
          entityType: 'location',
          entityId: created.id,
          metadata: { name: created.name },
        });
        return created;
      });
      res.status(201).json({ location });
    } catch (err) {
      if (isUniqueViolation(err)) throw nameTaken();
      throw err;
    }
  });

  router.patch(
    '/locations/:id',
    auth,
    requirePermission(['settings', 'edit']),
    async (req, res) => {
      const ctx = tenantContext(req);
      const id = parseId(req.params.id);
      const body = updateLocationBodySchema.parse(req.body);
      try {
        const location = await withContext(db, dbContext(ctx), async (tx) => {
          await assertContacts(tx, ctx, [
            body.leadContactMembershipId,
            body.backupContactMembershipId,
          ]);
          if (body.reminderHours) {
            // A new time that is already over for an appointment is skipped, not sent late.
            await tx
              .update(appointments)
              .set({ remindersFrom: new Date() })
              .where(
                and(
                  eq(appointments.tenantId, ctx.tenantId),
                  eq(appointments.locationId, id),
                  eq(appointments.status, 'scheduled'),
                  sql`exists (select 1 from ${locations} where ${locations.id} = ${id} and ${locations.reminderHours} <> ${sql.param(body.reminderHours, locations.reminderHours)})`,
                ),
              );
          }
          const [updated] = await tx
            .update(locations)
            .set(body)
            .where(and(eq(locations.tenantId, ctx.tenantId), eq(locations.id, id)))
            .returning();
          if (!updated) throw notFound();
          // Checked on the merged row: a patch may carry only one of the two.
          if (
            body.leadContactMembershipId !== undefined ||
            body.backupContactMembershipId !== undefined
          ) {
            assertDistinctContacts(updated);
          }
          await writeAudit(tx, req.auditContext, {
            tenantId: ctx.tenantId,
            actorUserId: ctx.userId,
            action: 'location.updated',
            entityType: 'location',
            entityId: id,
            metadata: { changes: body },
          });
          return updated;
        });
        res.json({ location });
      } catch (err) {
        if (isUniqueViolation(err)) throw nameTaken();
        throw err;
      }
    },
  );

  router.delete(
    '/locations/:id',
    auth,
    requirePermission(['settings', 'edit']),
    async (req, res) => {
      const ctx = tenantContext(req);
      const id = parseId(req.params.id);
      await withContext(db, dbContext(ctx), async (tx) => {
        const [deleted] = await tx
          .delete(locations)
          .where(and(eq(locations.tenantId, ctx.tenantId), eq(locations.id, id)))
          .returning({ id: locations.id, name: locations.name });
        if (!deleted) throw notFound();
        await writeAudit(tx, req.auditContext, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'location.deleted',
          entityType: 'location',
          entityId: id,
          metadata: { name: deleted.name },
        });
      }).catch((err: unknown) => {
        // Appointments keep their branch; leads only lose it.
        if (isForeignKeyViolation(err)) {
          throw conflict('location_in_use', 'The branch still has appointments');
        }
        throw err;
      });
      res.status(204).end();
    },
  );

  return router;
}
