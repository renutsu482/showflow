import { updateMemberBodySchema } from '@showflow/shared';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import { Router } from 'express';

import { writeAudit } from '../audit/audit.js';
import { withContext, type Transaction } from '../db/client.js';
import { followUps, memberships, roles, userLocationScopes, users } from '../db/schema.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { parseId } from '../lib/http.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import type { AppDeps, TenantContext } from '../types.js';
import { resolveRoleAndLocations } from './invitations.js';

async function countOwners(tx: Transaction, tenantId: string): Promise<number> {
  const [row] = await tx
    .select({ n: count() })
    .from(memberships)
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.tenantId, tenantId), eq(roles.key, 'owner')));
  return row?.n ?? 0;
}

async function findMember(tx: Transaction, ctx: TenantContext, id: string) {
  const [row] = await tx
    .select({ membership: memberships, role: roles })
    .from(memberships)
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.id, id), eq(memberships.tenantId, ctx.tenantId)))
    .limit(1);
  if (!row) throw notFound();
  return row;
}

export function membersRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();
  const auth = requireAuth(deps);

  router.get('/members', auth, requirePermission(['users', 'view']), async (req, res) => {
    const ctx = tenantContext(req);
    const result = await withContext(db, dbContext(ctx), async (tx) => {
      const rows = await tx
        .select({
          id: memberships.id,
          userId: users.id,
          name: users.name,
          email: users.email,
          hasPhone: sql<boolean>`${users.phone} is not null`,
          roleId: roles.id,
          roleKey: roles.key,
          roleName: roles.name,
          createdAt: memberships.createdAt,
        })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .innerJoin(roles, eq(roles.id, memberships.roleId))
        .where(eq(memberships.tenantId, ctx.tenantId))
        .orderBy(asc(users.name));
      const scopes = await tx
        .select({
          membershipId: userLocationScopes.membershipId,
          locationId: userLocationScopes.locationId,
        })
        .from(userLocationScopes)
        .where(eq(userLocationScopes.tenantId, ctx.tenantId));
      return rows.map((r) => ({
        ...r,
        locationIds: scopes.filter((s) => s.membershipId === r.id).map((s) => s.locationId),
      }));
    });
    res.json({ members: result });
  });

  // Names only, for contact pickers (e.g. location lead and backup contacts).
  // Open to settings managers who may not see the full member list.
  router.get(
    '/members/options',
    auth,
    requirePermission(['users', 'view'], ['settings', 'view']),
    async (req, res) => {
      const ctx = tenantContext(req);
      const rows = await withContext(db, dbContext(ctx), (tx) =>
        tx
          .select({
            id: memberships.id,
            name: users.name,
            hasPhone: sql<boolean>`${users.phone} is not null`,
          })
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(eq(memberships.tenantId, ctx.tenantId))
          .orderBy(asc(users.name)),
      );
      res.json({ members: rows });
    },
  );

  router.patch('/members/:id', auth, requirePermission(['users', 'edit']), async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const body = updateMemberBodySchema.parse(req.body);

    await withContext(db, dbContext(ctx), async (tx) => {
      const current = await findMember(tx, ctx, id);
      if (current.membership.userId === ctx.userId && body.roleId !== undefined) {
        throw forbidden('You cannot change your own role');
      }

      const roleId = body.roleId ?? current.role.id;
      const requestedLocations =
        body.locationIds ??
        (
          await tx
            .select({ id: userLocationScopes.locationId })
            .from(userLocationScopes)
            .where(
              and(
                eq(userLocationScopes.tenantId, ctx.tenantId),
                eq(userLocationScopes.membershipId, id),
              ),
            )
        ).map((s) => s.id);
      const { role, locationIds } = await resolveRoleAndLocations(
        tx,
        ctx.tenantId,
        roleId,
        requestedLocations,
      );

      const touchesOwner = role.key === 'owner' || current.role.key === 'owner';
      if (touchesOwner && role.id !== current.role.id && ctx.role.key !== 'owner') {
        throw forbidden('Only owners can grant or remove the owner role');
      }
      if (current.role.key === 'owner' && role.key !== 'owner') {
        if ((await countOwners(tx, ctx.tenantId)) <= 1) {
          throw conflict('last_owner', 'A tenant needs at least one owner');
        }
      }

      await tx
        .update(memberships)
        .set({ roleId: role.id })
        .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.id, id)));
      await tx
        .delete(userLocationScopes)
        .where(
          and(
            eq(userLocationScopes.tenantId, ctx.tenantId),
            eq(userLocationScopes.membershipId, id),
          ),
        );
      if (locationIds.length > 0) {
        await tx.insert(userLocationScopes).values(
          locationIds.map((locationId) => ({
            tenantId: ctx.tenantId,
            membershipId: id,
            locationId,
          })),
        );
      }
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'member.updated',
        entityType: 'membership',
        entityId: id,
        metadata: {
          userId: current.membership.userId,
          fromRoleId: current.role.id,
          toRoleId: role.id,
          locationIds,
        },
      });
    });
    res.status(204).end();
  });

  router.delete('/members/:id', auth, requirePermission(['users', 'edit']), async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);

    await withContext(db, dbContext(ctx), async (tx) => {
      const current = await findMember(tx, ctx, id);
      if (current.membership.userId === ctx.userId) {
        throw forbidden('You cannot remove yourself');
      }
      if (current.role.key === 'owner') {
        if (ctx.role.key !== 'owner') throw forbidden('Only owners can remove owners');
        if ((await countOwners(tx, ctx.tenantId)) <= 1) {
          throw conflict('last_owner', 'A tenant needs at least one owner');
        }
      }
      await tx
        .update(followUps)
        .set({ assigneeUserId: null })
        .where(
          and(
            eq(followUps.tenantId, ctx.tenantId),
            eq(followUps.assigneeUserId, current.membership.userId),
            eq(followUps.status, 'open'),
          ),
        );
      await tx
        .delete(memberships)
        .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.id, id)));
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'member.removed',
        entityType: 'membership',
        entityId: id,
        metadata: { userId: current.membership.userId, roleId: current.role.id },
      });
    });
    res.status(204).end();
  });

  return router;
}
