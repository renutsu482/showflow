import {
  CHANNEL_TYPES,
  FUNNEL_STAGES,
  LEAD_STATUS_RANK,
  type ChannelType,
  type FunnelStage,
  type LeadStatus,
  type OverviewBranchRow,
  type OverviewChannelRow,
  type OverviewFunnelStage,
  type OverviewRevenue,
  type OverviewTotals,
  type TypeCounts,
} from '@showflow/shared';

import { activeMinutesBetween, type ActiveHours } from '../notify/time.js';

/** One request with everything the overview counts. */
export interface OverviewLead {
  locationId: string | null;
  channel: string;
  channelType: ChannelType;
  status: LeadStatus;
  createdAt: Date;
  acknowledgedAt: Date | null;
  escalatedAt: Date | null;
  /** Personal data was deleted: it still counts, but nobody can act on it. */
  anonymized: boolean;
  /** Phone or walk-in: acknowledged as it was entered, so it has no response time. */
  enteredByStaff: boolean;
  /** Every status the request was ever moved to. */
  reachedStatuses: LeadStatus[];
  appointmentCount: number;
  completedAppointmentCount: number;
  /** Net cents of the valid sales; null without one. */
  saleCents: number | null;
  /** It had sales and all of them were cancelled. */
  cancelledSaleOnly: boolean;
}

export interface OverviewLocation {
  id: string;
  name: string;
  timezone: string;
  escalationMinutes: number;
}

/** Rank of each funnel stage in LEAD_STATUS_RANK terms. */
const STAGE_RANK: Record<FunnelStage, number> = {
  requests: LEAD_STATUS_RANK.new,
  appointments: LEAD_STATUS_RANK.appointment,
  visited: LEAD_STATUS_RANK.visited,
  sales: LEAD_STATUS_RANK.sale,
};

/**
 * The furthest stage a request ever reached: a request that had an appointment and was
 * cancelled later still counts as an appointment.
 */
export function furthestRank(lead: OverviewLead): number {
  const ranks = [lead.status, ...lead.reachedStatuses].map((s) => LEAD_STATUS_RANK[s] ?? 0);
  if (lead.appointmentCount > 0) ranks.push(LEAD_STATUS_RANK.appointment);
  if (lead.completedAppointmentCount > 0) ranks.push(LEAD_STATUS_RANK.visited);
  if (lead.saleCents !== null) ranks.push(LEAD_STATUS_RANK.sale);
  const rank = Math.max(0, ...ranks);
  // A cancelled order is no sale, even if the request was once set to "sale".
  return lead.cancelledSaleOnly ? Math.min(rank, LEAD_STATUS_RANK.visited) : rank;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const round1 = (value: number | null) => (value === null ? null : Math.round(value * 10) / 10);

interface Counted {
  lead: OverviewLead;
  rank: number;
  /** Active minutes until the acknowledgement; null while open. */
  response: number | null;
}

export type HoursFor = (locationId: string | null) => ActiveHours;

function count(leads: OverviewLead[], hoursFor: HoursFor): Counted[] {
  return leads.map((lead) => ({
    lead,
    rank: furthestRank(lead),
    response:
      lead.acknowledgedAt && !lead.enteredByStaff
        ? activeMinutesBetween(lead.createdAt, lead.acknowledgedAt, hoursFor(lead.locationId))
        : null,
  }));
}

/** How many requests reached each stage, from their furthest ranks. */
export function countStages(ranks: number[]) {
  const reached = (stage: FunnelStage) => ranks.filter((r) => r >= STAGE_RANK[stage]).length;
  const requests = ranks.length;
  const sales = reached('sales');
  return {
    requests,
    appointments: reached('appointments'),
    visited: reached('visited'),
    sales,
    closeRate: requests > 0 ? sales / requests : null,
  };
}

const responseMedian = (rows: Counted[]) =>
  round1(median(rows.flatMap((r) => (r.response === null ? [] : [r.response]))));

function totals(rows: Counted[]): OverviewTotals {
  return { ...countStages(rows.map((r) => r.rank)), responseMinutes: responseMedian(rows) };
}

export function computeTotals(leads: OverviewLead[], hoursFor: HoursFor): OverviewTotals {
  return totals(count(leads, hoursFor));
}

export interface OverviewNumbers {
  totals: OverviewTotals;
  revenue: OverviewRevenue | null;
  openUnacknowledged: number;
  funnel: OverviewFunnelStage[];
  channels: OverviewChannelRow[];
  branches: OverviewBranchRow[];
}

/** Null as long as the business has no sales at all, so that no column of zeros appears. */
export function revenueOf(
  rows: Array<{ lead: Pick<OverviewLead, 'saleCents'> }>,
  hasSales: boolean,
): OverviewRevenue | null {
  if (!hasSales) return null;
  const cents = rows.reduce((sum, r) => sum + (r.lead.saleCents ?? 0), 0);
  return { amount: cents / 100, currency: 'EUR' };
}

export function computeOverview(
  leads: OverviewLead[],
  locations: OverviewLocation[],
  hoursFor: HoursFor,
  hasSales = false,
): OverviewNumbers {
  const rows = count(leads, hoursFor);

  const funnel = FUNNEL_STAGES.map((stage) => {
    const inStage = rows.filter((r) => r.rank >= STAGE_RANK[stage]);
    const byType = Object.fromEntries(
      CHANNEL_TYPES.map((type) => [
        type,
        inStage.filter((r) => r.lead.channelType === type).length,
      ]),
    ) as TypeCounts;
    return { stage, total: inStage.length, byType };
  });

  const byChannel = new Map<string, Counted[]>();
  for (const row of rows) {
    const key = `${row.lead.channelType}\u0000${row.lead.channel}`;
    byChannel.set(key, [...(byChannel.get(key) ?? []), row]);
  }
  const channels = [...byChannel.values()]
    .map((group): OverviewChannelRow => {
      const t = totals(group);
      return {
        channel: group[0]!.lead.channel,
        channelType: group[0]!.lead.channelType,
        requests: t.requests,
        appointments: t.appointments,
        visited: t.visited,
        sales: t.sales,
        revenue: revenueOf(group, hasSales),
      };
    })
    .sort((a, b) => b.requests - a.requests || a.channel.localeCompare(b.channel));

  const branches = locations
    .map((location): OverviewBranchRow => {
      const group = rows.filter((r) => r.lead.locationId === location.id);
      const t = totals(group);
      const timed = group.filter((r) => !r.lead.enteredByStaff);
      const inTime = timed.filter(
        (r) => r.response !== null && r.response <= location.escalationMinutes,
      ).length;
      return {
        locationId: location.id,
        name: location.name,
        requests: t.requests,
        appointments: t.appointments,
        visited: t.visited,
        sales: t.sales,
        responseMinutes: t.responseMinutes,
        acknowledgedInTimeRate: timed.length > 0 ? inTime / timed.length : null,
        escalated: group.filter((r) => r.lead.escalatedAt !== null).length,
        revenue: revenueOf(group, hasSales),
      };
    })
    .sort((a, b) => b.requests - a.requests || a.name.localeCompare(b.name));

  return {
    totals: totals(rows),
    revenue: revenueOf(rows, hasSales),
    openUnacknowledged: rows.filter(
      (r) => r.lead.acknowledgedAt === null && r.lead.status !== 'cancelled' && !r.lead.anonymized,
    ).length,
    funnel,
    channels,
    branches,
  };
}
