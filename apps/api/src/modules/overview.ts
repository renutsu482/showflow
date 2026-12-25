import {
  OVERVIEW_DEFAULT_DAYS,
  OVERVIEW_MAX_DAYS,
  OVERVIEW_RECENT_LIMIT,
  overviewQuerySchema,
  type LeadStatus,
  type Overview,
  type OverviewQuery,
} from '@showflow/shared';
import { and, asc, desc, eq, gte, inArray, isNull, lt, type SQL, sql } from 'drizzle-orm';
import { Router } from 'express';

import { withContext, type Transaction } from '../db/client.js';
import { leads, locations, sales } from '../db/schema.js';
import { locationScope, maskName } from '../leads/service.js';
import { badRequest } from '../lib/errors.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import { activeHours, localParts, zonedTime } from '../notify/time.js';
import {
  computeOverview,
  computeTotals,
  type HoursFor,
  type OverviewLead,
  type OverviewLocation,
} from '../overview/compute.js';
import type { AppDeps, TenantContext } from '../types.js';

/** Day boundaries of the report; the dashboard uses German time. */
const REPORT_TIME_ZONE = 'Europe/Berlin';
const DAY = 86_400_000;

const parseDay = (isoDate: string) => isoDate.split('-').map(Number) as [number, number, number];

/** Calendar day plus `days`, as ISO date. */
function shiftDay(isoDate: string, days: number): string {
  const [y, m, d] = parseDay(isoDate);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function dayStart(isoDate: string): Date {
  const [y, m, d] = parseDay(isoDate);
  return zonedTime(y, m, d, 0, 0, REPORT_TIME_ZONE);
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1;

/** The requested period and the period of the same length right before it. */
export function overviewRange(q: Pick<OverviewQuery, 'from' | 'to'>, now: Date) {
  const p = localParts(now, REPORT_TIME_ZONE);
  const today = new Date(Date.UTC(p.year, p.month - 1, p.day)).toISOString().slice(0, 10);
  const to = q.to ?? today;
  const from = q.from ?? shiftDay(to, -(OVERVIEW_DEFAULT_DAYS - 1));
  const days = daysBetween(from, to);
  return { from, to, previousFrom: shiftDay(from, -days), previousTo: shiftDay(from, -1), days };
}

export function overviewRouter(deps: AppDeps): Router {
  const { db, env } = deps;
  const router = Router();
  const auth = requireAuth(deps);
  const view = requirePermission(['overview', 'view']);

  /**
   * Requests received in [from, to], without repeats. Anonymized requests stay in: deleting
   * personal data must not change the statistics.
   */
  function filters(ctx: TenantContext, q: OverviewQuery, from: string, to: string): SQL[] {
    const conditions: Array<SQL | undefined> = [
      eq(leads.tenantId, ctx.tenantId),
      locationScope(ctx),
      gte(leads.createdAt, dayStart(from)),
      lt(leads.createdAt, dayStart(shiftDay(to, 1))),
      q.locationId ? inArray(leads.locationId, q.locationId) : undefined,
      q.channelType ? inArray(leads.channelType, q.channelType) : undefined,
      q.channel ? eq(leads.channel, q.channel) : undefined,
    ];
    return conditions.filter((c): c is SQL => c !== undefined);
  }

  async function loadLeads(tx: Transaction, where: SQL[]): Promise<OverviewLead[]> {
    const rows = await tx
      .select({
        locationId: leads.locationId,
        channel: leads.channel,
        channelType: leads.channelType,
        status: leads.status,
        createdAt: leads.createdAt,
        acknowledgedAt: leads.acknowledgedAt,
        escalatedAt: leads.escalatedAt,
        anonymizedAt: leads.anonymizedAt,
        source: leads.source,
        // Table names are written out: in a select from one table Drizzle renders columns
        // inside sql`` without their table, which would bind "id" to the inner table.
        reachedStatuses: sql<LeadStatus[] | null>`(
          select array_agg(distinct e.data ->> 'to')
          from lead_events e
          where e.lead_id = "leads"."id" and e.type = 'status_changed'
        )`,
        appointmentCount: sql<number>`(
          select count(*)::int from appointments a where a.lead_id = "leads"."id"
        )`,
        completedAppointmentCount: sql<number>`(
          select count(*)::int from appointments a
          where a.lead_id = "leads"."id" and a.status = 'completed'
        )`,
        // Null without a valid sale.
        saleCents: sql<number | null>`(
          select sum(s.amount_cents)::float8 from sales s
          where s.tenant_id = "leads"."tenant_id" and s.lead_id = "leads"."id" and not s.cancelled
        )`,
        saleCount: sql<number>`(
          select count(*)::int from sales s
          where s.tenant_id = "leads"."tenant_id" and s.lead_id = "leads"."id"
        )`,
      })
      .from(leads)
      .where(and(...where, isNull(leads.duplicateOfLeadId)));
    return rows.map(({ anonymizedAt, saleCount, source, ...row }) => ({
      ...row,
      enteredByStaff: source === 'staff',
      cancelledSaleOnly: saleCount > 0 && row.saleCents === null,
      anonymized: anonymizedAt !== null,
      reachedStatuses: row.reachedStatuses ?? [],
    }));
  }

  router.get('/overview', auth, view, async (req, res) => {
    const ctx = tenantContext(req);
    const q = overviewQuerySchema.parse(req.query);
    const range = overviewRange(q, new Date());
    if (range.days > OVERVIEW_MAX_DAYS) {
      throw badRequest('period_too_long', `The period may cover at most ${OVERVIEW_MAX_DAYS} days`);
    }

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
      const current = await loadLeads(tx, filters(ctx, q, range.from, range.to));
      const previous = await loadLeads(tx, filters(ctx, q, range.previousFrom, range.previousTo));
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
          duplicateOfLeadId: leads.duplicateOfLeadId,
          acknowledgedAt: leads.acknowledgedAt,
          escalatedAt: leads.escalatedAt,
          createdAt: leads.createdAt,
        })
        .from(leads)
        .leftJoin(locations, eq(locations.id, leads.locationId))
        .where(and(...filters(ctx, q, range.from, range.to), isNull(leads.anonymizedAt)))
        .orderBy(desc(leads.createdAt))
        .limit(OVERVIEW_RECENT_LIMIT);
      const [anySale] = await tx
        .select({ id: sales.id })
        .from(sales)
        .where(eq(sales.tenantId, ctx.tenantId))
        .limit(1);
      return { branchRows, current, previous, recent, hasSales: Boolean(anySale) };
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
