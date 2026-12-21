import { createRoleBodySchema, updateRoleBodySchema } from '@showflow/shared';
import { and, asc, count, eq, gt, isNull, sql } from 'drizzle-orm';
import { Router } from 'express';

import { writeAudit } from '../audit/audit.js';
import { withContext } from '../db/client.js';
import { invitations, memberships, roles } from '../db/schema.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { isUniqueViolation, parseId } from '../lib/http.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import type { AppDeps } from '../types.js';

const nameTaken = () => conflict('name_taken', 'A role with this name already exists');

export function rolesRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();
  const auth = requireAuth(deps);

  // Readable for user management too: inviting someone means picking a role.
  router.get(
    '/roles',
    auth,
    requirePermission(['settings', 'view'], ['users', 'view']),
    async (req, res) => {
      const ctx = tenantContext(req);
      const rows = await withContext(db, dbContext(ctx), (tx) =>
        tx
          .select()
          .from(roles)
          .where(eq(roles.tenantId, ctx.tenantId))
          .orderBy(asc(roles.isSystem), asc(roles.name)),
      );
      res.json({ roles: rows });
    },
  );

  router.post('/roles', auth, requirePermission(['settings', 'edit']), async (req, res) => {
    const ctx = tenantContext(req);
    const body = createRoleBodySchema.parse(req.body);
    try {
      const role = await withContext(db, dbContext(ctx), async (tx) => {
        const [created] = await tx
          .insert(roles)
          .values({ tenantId: ctx.tenantId, isSystem: false, key: null, ...body })
          .returning();
        if (!created) throw new Error('Failed to create role');
        await writeAudit(tx, req.auditContext, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'role.created',
          entityType: 'role',
          entityId: created.id,
          metadata: { ...body },
        });
        return created;
      });
      res.status(201).json({ role });
    } catch (err) {
      if (isUniqueViolation(err)) throw nameTaken();
      throw err;
    }
  });

  router.patch('/roles/:id', auth, requirePermission(['settings', 'edit']), async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const body = updateRoleBodySchema.parse(req.body);
    try {
      const role = await withContext(db, dbContext(ctx), async (tx) => {
        const [current] = await tx
          .select()
          .from(roles)
          .where(and(eq(roles.tenantId, ctx.tenantId), eq(roles.id, id)))
          .limit(1);
        if (!current) throw notFound();
        if (current.key === 'owner') throw forbidden('The owner role cannot be changed');

        const [updated] = await tx
          .update(roles)
          .set(body)
          .where(and(eq(roles.tenantId, ctx.tenantId), eq(roles.id, id)))
          .returning();
        await writeAudit(tx, req.auditContext, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'role.updated',
          entityType: 'role',
          entityId: id,
          metadata: {
            before: {
              name: current.name,
              permissions: current.permissions,
              piiAccess: current.piiAccess,
              locationScoped: current.locationScoped,
            },
            after: body,
          },
        });
        return updated;
      });
      res.json({ role });
    } catch (err) {
      if (isUniqueViolation(err)) throw nameTaken();
      throw err;
    }
  });

  router.delete('/roles/:id', auth, requirePermission(['settings', 'edit']), async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    await withContext(db, dbContext(ctx), async (tx) => {
      const [current] = await tx
        .select()
        .from(roles)
        .where(and(eq(roles.tenantId, ctx.tenantId), eq(roles.id, id)))
        .limit(1);
      if (!current) throw notFound();
      if (current.isSystem) throw forbidden('System roles cannot be deleted');

      const [members] = await tx
        .select({ n: count() })
        .from(memberships)
        .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.roleId, id)));
      const [invites] = await tx
        .select({ n: count() })
        .from(invitations)
        .where(
          and(
            eq(invitations.tenantId, ctx.tenantId),
            eq(invitations.roleId, id),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
            gt(invitations.expiresAt, sql`now()`),
          ),
        );
      if ((members?.n ?? 0) > 0 || (invites?.n ?? 0) > 0) {
        throw conflict('role_in_use', 'The role is assigned to members or invitations');
      }

      await tx.delete(roles).where(and(eq(roles.tenantId, ctx.tenantId), eq(roles.id, id)));
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'role.deleted',
        entityType: 'role',
        entityId: id,
        metadata: { name: current.name },
      });
    });
    res.status(204).end();
  });

  return router;
}
