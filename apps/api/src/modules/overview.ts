import { OVERVIEW_RECENT_LIMIT, overviewQuerySchema, type Overview } from '@showflow/shared';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { Router } from 'express';

import { withContext } from '../db/client.js';
import { leads, locations } from '../db/schema.js';
import { locationScope, maskName } from '../leads/service.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import { activeHours } from '../notify/time.js';
import {
  computeOverview,
  computeTotals,
  type HoursFor,
  type OverviewLocation,
} from '../overview/compute.js';
import {
  loadLeads,
  overviewRange,
  REPORT_TIME_ZONE,
  requestFilters,
  tenantHasSales,
} from '../overview/load.js';
import type { AppDeps } from '../types.js';

export function overviewRouter(deps: AppDeps): Router {
  const { db, env } = deps;
  const router = Router();
  const auth = requireAuth(deps);
  const view = requirePermission(['overview', 'view']);

  router.get('/overview', auth, view, async (req, res) => {
    const ctx = tenantContext(req);
    const q = overviewQuerySchema.parse(req.query);
    const range = overviewRange(q, new Date());

    const data = await withContext(db, dbContext(ctx), async (tx) => {
      const branchRows = await tx
        .select({
          id: locations.id,
          name: locations.name,
          timezone: locations.timezone,
          escalationMinutes: locations.escalationMinutes,
        })
        .from(locations)
        .where(and(eq(locations.tenantId, ctx.tenantId), locationScope(ctx, locations.id)))
        .orderBy(asc(locations.name));
      const current = await loadLeads(tx, requestFilters(ctx, q, range.from, range.to));
      const previous = await loadLeads(
        tx,
        requestFilters(ctx, q, range.previousFrom, range.previousTo),
      );
      const recent = await tx
        .select({
          id: leads.id,
          name: leads.name,
          status: leads.status,
          locationName: locations.name,
          channel: leads.channel,
          channelType: leads.channelType,
          preferredDate: leads.preferredDate,
          timeWindow: leads.timeWindow,
          preferredTime: leads.preferredTime,
          duplicateOfLeadId: leads.duplicateOfLeadId,
          acknowledgedAt: leads.acknowledgedAt,
          escalatedAt: leads.escalatedAt,
          createdAt: leads.createdAt,
        })
        .from(leads)
        .leftJoin(locations, eq(locations.id, leads.locationId))
        .where(and(...requestFilters(ctx, q, range.from, range.to), isNull(leads.anonymizedAt)))
        .orderBy(desc(leads.createdAt))
        .limit(OVERVIEW_RECENT_LIMIT);
      const hasSales = await tenantHasSales(tx, ctx.tenantId);
      return { branchRows, current, previous, recent, hasSales };
    });

    const branches: OverviewLocation[] = q.locationId
      ? data.branchRows.filter((b) => q.locationId!.includes(b.id))
      : data.branchRows;
    const zones = new Map(data.branchRows.map((b) => [b.id, b.timezone]));
    // The same active hours the escalation timer uses.
    const hoursFor: HoursFor = (locationId) =>
      activeHours(env, (locationId && zones.get(locationId)) || REPORT_TIME_ZONE);

    const numbers = computeOverview(data.current, branches, hoursFor, data.hasSales);
    const body: Overview = {
      range: {
        from: range.from,
        to: range.to,
        previousFrom: range.previousFrom,
        previousTo: range.previousTo,
      },
      activeHours: { fromHour: env.NOTIFY_ACTIVE_FROM_HOUR, toHour: env.NOTIFY_ACTIVE_TO_HOUR },
      kpis: {
        ...numbers.totals,
        openUnacknowledged: numbers.openUnacknowledged,
        revenue: numbers.revenue,
        previous: computeTotals(data.previous, hoursFor),
      },
      funnel: numbers.funnel,
      channels: numbers.channels,
      branches: numbers.branches,
      recent: data.recent.map((lead) => ({
        ...lead,
        name: ctx.role.piiAccess ? lead.name : maskName(lead.name),
        acknowledgedAt: lead.acknowledgedAt?.toISOString() ?? null,
        escalatedAt: lead.escalatedAt?.toISOString() ?? null,
        createdAt: lead.createdAt.toISOString(),
      })),
    };
    res.json(body);
  });

  return router;
}
