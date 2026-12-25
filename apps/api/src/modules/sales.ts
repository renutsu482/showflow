import { canImportSales, reviewSaleBodySchema, saleImportBodySchema } from '@showflow/shared';
import { and, asc, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import express, { Router, type RequestHandler } from 'express';

import { writeAudit } from '../audit/audit.js';
import { withContext } from '../db/client.js';
import { leads, locations, saleImports, sales, users } from '../db/schema.js';
import { forbidden } from '../lib/errors.js';
import { parseId } from '../lib/http.js';
import { dbContext, requireAuth, tenantContext } from '../middleware/auth.js';
import { importSales, reviewSale, undoImport } from '../sales/import.js';
import type { AppDeps } from '../types.js';

/** Its body is larger than the app's limit, see app.ts. */
export const SALES_IMPORT_PATH = '/sales/imports';
const IMPORTS_SHOWN = 50;
const REVIEWS_SHOWN = 100;

const manage: RequestHandler = (req, _res, next) => {
  if (!canImportSales(tenantContext(req).role)) throw forbidden();
  next();
};

/** Sales of the store, matched to requests (rules in sales/match.ts). */
export function salesRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();
  const auth = requireAuth(deps);

  router.post(SALES_IMPORT_PATH, auth, manage, express.json({ limit: '3mb' }), async (req, res) => {
    const ctx = tenantContext(req);
    const body = saleImportBodySchema.parse(req.body);
    const result = await withContext(db, dbContext(ctx), async (tx) => {
      const created = await importSales(tx, ctx, body.rows, body.fileName);
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'sales.imported',
        entityType: 'sale_import',
        entityId: created.id,
        metadata: {
          name: body.fileName,
          created: created.counts.created,
          updated: created.counts.updated,
        },
      });
      return created;
    });
    res.status(201).json({ import: { id: result.id, ...result.counts } });
  });

  router.get(SALES_IMPORT_PATH, auth, manage, async (req, res) => {
    const ctx = tenantContext(req);
    const rows = await withContext(db, dbContext(ctx), (tx) =>
      tx
        .select({
          id: saleImports.id,
          fileName: saleImports.fileName,
          counts: saleImports.counts,
          createdByName: users.name,
          createdAt: saleImports.createdAt,
          undoneAt: saleImports.undoneAt,
        })
        .from(saleImports)
        .leftJoin(users, eq(users.id, saleImports.createdByUserId))
        .where(eq(saleImports.tenantId, ctx.tenantId))
        .orderBy(desc(saleImports.number))
        .limit(IMPORTS_SHOWN),
    );
    const latest = rows.find((row) => !row.undoneAt)?.id;
    res.json({
      imports: rows.map(({ counts, ...row }) => ({
        ...row,
        ...counts,
        canUndo: row.id === latest,
      })),
    });
  });

  router.post('/sales/imports/:id/undo', auth, manage, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    await withContext(db, dbContext(ctx), async (tx) => {
      const undone = await undoImport(tx, ctx, id);
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'sales.import_undone',
        entityType: 'sale_import',
        entityId: id,
        metadata: { name: undone.fileName },
      });
    });
    res.status(204).end();
  });

  /** Sales whose email and phone lead to different customers, with their requests. */
  router.get('/sales/review', auth, manage, async (req, res) => {
    const ctx = tenantContext(req);
    const result = await withContext(db, dbContext(ctx), async (tx) => {
      const where = and(eq(sales.tenantId, ctx.tenantId), eq(sales.matchStatus, 'review'));
      const [total] = await tx.select({ value: count() }).from(sales).where(where);
      const open = await tx
        .select({
          id: sales.id,
          orderNo: sales.orderRef,
          amountCents: sales.amountCents,
          soldOn: sales.soldOn,
          cancelled: sales.cancelled,
          candidateLeadIds: sales.candidateLeadIds,
        })
        .from(sales)
        .where(where)
        .orderBy(desc(sales.soldOn), asc(sales.orderRef))
        .limit(REVIEWS_SHOWN);
      const ids = [...new Set(open.flatMap((sale) => sale.candidateLeadIds))];
      const requests =
        ids.length > 0
          ? await tx
              .select({
                id: leads.id,
                name: leads.name,
                email: leads.email,
                phone: leads.phone,
                status: leads.status,
                locationName: locations.name,
                createdAt: leads.createdAt,
              })
              .from(leads)
              .leftJoin(locations, eq(locations.id, leads.locationId))
              .where(
                and(
                  eq(leads.tenantId, ctx.tenantId),
                  inArray(leads.id, ids),
                  isNull(leads.anonymizedAt),
                ),
              )
              .orderBy(asc(leads.createdAt))
          : [];
      return {
        total: total?.value ?? 0,
        sales: open.map(({ candidateLeadIds, ...sale }) => ({
          ...sale,
          candidates: requests.filter((lead) => candidateLeadIds.includes(lead.id)),
        })),
      };
    });
    res.json(result);
  });

  router.post('/sales/:id/match', auth, manage, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const { leadId } = reviewSaleBodySchema.parse(req.body);
    await withContext(db, dbContext(ctx), async (tx) => {
      await reviewSale(tx, ctx, id, leadId);
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'sale.reviewed',
        entityType: 'sale',
        entityId: id,
        metadata: { matched: leadId !== null },
      });
    });
    res.status(204).end();
  });

  return router;
}
