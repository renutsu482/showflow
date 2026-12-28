import {
  OVERVIEW_DEFAULT_DAYS,
  OVERVIEW_MAX_DAYS,
  type LeadStatus,
  type OverviewQuery,
} from '@showflow/shared';
import { and, eq, gte, inArray, isNull, lt, type SQL, sql } from 'drizzle-orm';

import type { Transaction } from '../db/client.js';
import { leads, sales } from '../db/schema.js';
import { locationScope } from '../leads/service.js';
import { badRequest } from '../lib/errors.js';
import { localParts, zonedTime } from '../notify/time.js';
import type { TenantContext } from '../types.js';
import type { OverviewLead } from './compute.js';

/** Day boundaries of the report; the dashboard uses German time. */
export const REPORT_TIME_ZONE = 'Europe/Berlin';
const DAY = 86_400_000;

const parseDay = (isoDate: string) => isoDate.split('-').map(Number) as [number, number, number];

/** Calendar day plus `days`, as ISO date. */
export function shiftDay(isoDate: string, days: number): string {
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
  if (days > OVERVIEW_MAX_DAYS) {
    throw badRequest('period_too_long', `The period may cover at most ${OVERVIEW_MAX_DAYS} days`);
  }
  return { from, to, previousFrom: shiftDay(from, -days), previousTo: shiftDay(from, -1), days };
}

/**
 * Requests received in [from, to], without repeats. Anonymized requests stay in: deleting
 * personal data must not change the statistics.
 */
export function requestFilters(
  ctx: TenantContext,
  q: OverviewQuery,
  from: string,
  to: string,
): SQL[] {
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

/** What the reports group by, on top of what the overview counts. */
export interface ReportLead extends OverviewLead {
  campaign: string | null;
  interest: string | null;
}

export async function loadLeads(tx: Transaction, where: SQL[]): Promise<ReportLead[]> {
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
      campaign: leads.utmCampaign,
      interest: leads.interest,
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

/** Revenue is only shown once the business has any sale. */
export async function tenantHasSales(tx: Transaction, tenantId: string): Promise<boolean> {
  const [sale] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.tenantId, tenantId))
    .limit(1);
  return Boolean(sale);
}
