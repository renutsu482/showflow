import { auditLogQuerySchema } from '@showflow/shared';
import { and, desc, eq, lt } from 'drizzle-orm';
import { Router } from 'express';

import { withContext } from '../db/client.js';
import { auditLogs, users } from '../db/schema.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import type { AppDeps } from '../types.js';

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
      const rows = await withContext(db, dbContext(ctx), (tx) =>
        tx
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
            ),
          )
          .orderBy(desc(auditLogs.id))
          .limit(query.limit),
      );
      const last = rows.at(-1);
      res.json({
        entries: rows,
        nextBefore: rows.length === query.limit && last ? last.id : null,
      });
    },
  );

  return router;
}
