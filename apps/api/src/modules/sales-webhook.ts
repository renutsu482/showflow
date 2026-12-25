import { saleImportBodySchema } from '@showflow/shared';
import { sql } from 'drizzle-orm';
import express, { Router, type RequestHandler } from 'express';

import { writeAudit } from '../audit/audit.js';
import { withContext } from '../db/client.js';
import { unauthorized } from '../lib/errors.js';
import { limiter } from '../lib/http.js';
import { hashToken } from '../lib/tokens.js';
import { importSales } from '../sales/import.js';
import type { AppDeps } from '../types.js';

/** Its body is larger than the app's limit, see app.ts. */
export const SALES_HOOK_PATH = '/hooks/sales';

/**
 * Sales sent by the store's ERP system or an automation: same body and rules as the CSV
 * import. The key in the Authorization header names the tenant.
 */
export function salesWebhookRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();

  // Runs before the body is read, so that nothing large is accepted without a key.
  const authenticate: RequestHandler = async (req, res, next) => {
    const key = /^Bearer (\S+)$/i.exec(req.get('authorization') ?? '')?.[1];
    const found = key
      ? await db.execute<{ tenant_id: string }>(
          sql`select * from find_sales_key(${hashToken(key)})`,
        )
      : null;
    const tenantId = found?.rows[0]?.tenant_id;
    if (!tenantId) throw unauthorized();
    res.locals.tenantId = tenantId;
    next();
  };

  router.post(
    SALES_HOOK_PATH,
    limiter({ windowMinutes: 15, limit: 300 }),
    authenticate,
    express.json({ limit: '3mb' }),
    async (req, res) => {
      const tenantId = res.locals.tenantId as string;
      const body = saleImportBodySchema.parse(req.body);
      const result = await withContext(db, { tenantId }, async (tx) => {
        const actor = { tenantId, userId: null };
        const created = await importSales(tx, actor, body.rows, body.fileName, 'webhook');
        if (!created.id) return created;
        await writeAudit(tx, req.auditContext, {
          tenantId,
          actorUserId: null,
          action: 'sales.imported',
          entityType: 'sale_import',
          entityId: created.id,
          metadata: {
            name: body.fileName,
            source: 'webhook',
            created: created.counts.created,
            updated: created.counts.updated,
          },
        });
        return created;
      });
      res.status(201).json({ import: { id: result.id, ...result.counts } });
    },
  );

  return router;
}
