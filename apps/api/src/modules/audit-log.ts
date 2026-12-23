import { auditLogQuerySchema } from '@showflow/shared';
import { and, desc, eq, gte, inArray, lt } from 'drizzle-orm';
import { Router } from 'express';

import { withContext, type Transaction } from '../db/client.js';
import { auditLogs, memberships, users } from '../db/schema.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import type { AppDeps } from '../types.js';
import { dayStart } from './leads.js';

interface EntryRow {
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown>;
}

/**
 * Names of the people behind membership entries. They are looked up instead of being
 * stored in the log, so a name disappears together with the account.
 */
async function memberNames(tx: Transaction, tenantId: string, rows: EntryRow[]) {
  const entries = rows.filter((r) => r.entityType === 'membership' && r.entityId !== null);
  if (entries.length === 0) return () => null;
  const current = await tx
    .select({ id: memberships.id, userId: memberships.userId })
    .from(memberships)
    .where(
      and(
        eq(memberships.tenantId, tenantId),
        inArray(memberships.id, [...new Set(entries.map((r) => r.entityId!))]),
      ),
    );
  const userByMembership = new Map(current.map((m) => [m.id, m.userId]));
  // The membership of a removed person is gone; the entry still knows the account.
  const userIdOf = (r: EntryRow) =>
    userByMembership.get(r.entityId ?? '') ??
    (typeof r.metadata.userId === 'string' ? r.metadata.userId : null);
  const userIds = [...new Set(entries.map(userIdOf).filter((id): id is string => id !== null))];
  const people =
    userIds.length > 0
      ? await tx
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];
  const nameByUser = new Map(people.map((p) => [p.id, p.name]));
  return (r: EntryRow) =>
    r.entityType === 'membership' ? (nameByUser.get(userIdOf(r) ?? '') ?? null) : null;
}

export function auditLogRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();

  router.get(
    '/audit-log',
    requireAuth(deps),
    requirePermission(['settings', 'view']),
    async (req, res) => {
      const ctx = tenantContext(req);
      const query = auditLogQuerySchema.parse(req.query);
      const entries = await withContext(db, dbContext(ctx), async (tx) => {
        const rows = await tx
          .select({
            id: auditLogs.id,
            action: auditLogs.action,
            entityType: auditLogs.entityType,
            entityId: auditLogs.entityId,
            metadata: auditLogs.metadata,
            ip: auditLogs.ip,
            userAgent: auditLogs.userAgent,
            requestId: auditLogs.requestId,
            createdAt: auditLogs.createdAt,
            actor: { id: users.id, name: users.name },
          })
          .from(auditLogs)
          .leftJoin(users, eq(users.id, auditLogs.actorUserId))
          .where(
            and(
              eq(auditLogs.tenantId, ctx.tenantId),
              query.before ? lt(auditLogs.id, query.before) : undefined,
              query.action ? inArray(auditLogs.action, query.action) : undefined,
              query.actorId ? eq(auditLogs.actorUserId, query.actorId) : undefined,
              query.from ? gte(auditLogs.createdAt, dayStart(query.from)) : undefined,
              query.to ? lt(auditLogs.createdAt, dayStart(query.to, 1)) : undefined,
            ),
          )
          .orderBy(desc(auditLogs.id))
          .limit(query.limit);
        const nameOf = await memberNames(tx, ctx.tenantId, rows);
        return rows.map((row) => ({ ...row, memberName: nameOf(row) }));
      });
      const last = entries.at(-1);
      res.json({
        entries,
        nextBefore: entries.length === query.limit && last ? last.id : null,
      });
    },
  );

  return router;
}
