import { reportQuerySchema, type Report } from '@showflow/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { Router } from 'express';

import { withContext } from '../db/client.js';
import { forms, locations } from '../db/schema.js';
import { locationScope } from '../leads/service.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import { loadLeads, overviewRange, requestFilters, tenantHasSales } from '../overview/load.js';
import { computeReport } from '../overview/report.js';
import type { AppDeps } from '../types.js';

export function reportsRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();

  router.get(
    '/reports',
    requireAuth(deps),
    requirePermission(['reports', 'view']),
    async (req, res) => {
      const ctx = tenantContext(req);
      const q = reportQuerySchema.parse(req.query);
      const { from, to } = overviewRange(q, new Date());

      const body = await withContext(db, dbContext(ctx), async (tx): Promise<Report> => {
        const branches = await tx
          .select({ id: locations.id, name: locations.name })
          .from(locations)
          .where(
            and(
              eq(locations.tenantId, ctx.tenantId),
              locationScope(ctx, locations.id),
              q.locationId ? inArray(locations.id, q.locationId) : undefined,
            ),
          )
          .orderBy(asc(locations.name));
        const formRows = await tx
          .select({ fields: forms.fields })
          .from(forms)
          .where(eq(forms.tenantId, ctx.tenantId));
        const interests = new Set(
          formRows.flatMap((form) =>
            form.fields.flatMap((f) => (f.type === 'interest' ? f.options.map((o) => o.de) : [])),
          ),
        );
        const requests = await loadLeads(tx, requestFilters(ctx, q, from, to));
        const hasSales = await tenantHasSales(tx, ctx.tenantId);
        return {
          range: { from, to },
          interval: q.interval,
          ...computeReport(requests, {
            from,
            to,
            interval: q.interval,
            branches,
            interests,
            hasSales,
          }),
        };
      });
      res.json(body);
    },
  );

  return router;
}
