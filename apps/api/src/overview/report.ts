import type {
  ReportGroup,
  ReportGroupRow,
  ReportInterval,
  ReportNumbers,
  ReportPeriodRow,
} from '@showflow/shared';

import { localParts } from '../notify/time.js';
import { countStages, furthestRank, revenueOf } from './compute.js';
import { REPORT_TIME_ZONE, shiftDay, type ReportLead } from './load.js';

interface Ranked {
  lead: ReportLead;
  rank: number;
}

const numbers = (rows: Ranked[], hasSales: boolean): ReportNumbers => ({
  ...countStages(rows.map((r) => r.rank)),
  revenue: revenueOf(rows, hasSales),
});

/** First day of the month or week (Monday) an ISO day belongs to. */
export function periodStart(day: string, interval: ReportInterval): string {
  if (interval === 'month') return `${day.slice(0, 7)}-01`;
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return shiftDay(day, -weekday);
}

/** Starts of all months or weeks that touch [from, to]. */
export function periodStarts(from: string, to: string, interval: ReportInterval): string[] {
  const starts: string[] = [];
  let start = periodStart(from, interval);
  while (start <= to) {
    starts.push(start);
    // 31 days after the first of a month is always in the next month.
    start = periodStart(shiftDay(start, interval === 'month' ? 31 : 7), interval);
  }
  return starts;
}

function germanDay(date: Date): string {
  const p = localParts(date, REPORT_TIME_ZONE);
  return new Date(Date.UTC(p.year, p.month - 1, p.day)).toISOString().slice(0, 10);
}

type Group = Pick<ReportGroupRow, 'name' | 'other' | 'channel' | 'channelType'>;
const plain = (name: string | null): Group => ({
  name,
  other: false,
  channel: null,
  channelType: null,
});

function groupRows(rows: Ranked[], groupOf: (lead: ReportLead) => Group, hasSales: boolean) {
  const groups = new Map<string, { group: Group; rows: Ranked[] }>();
  for (const row of rows) {
    const group = groupOf(row.lead);
    const key = JSON.stringify([group.name, group.other, group.channel, group.channelType]);
    const entry = groups.get(key);
    if (entry) entry.rows.push(row);
    else groups.set(key, { group, rows: [row] });
  }
  return [...groups.values()]
    .map((g): ReportGroupRow => ({ ...g.group, ...numbers(g.rows, hasSales) }))
    .sort((a, b) => b.requests - a.requests || (a.name ?? '').localeCompare(b.name ?? ''));
}

export function computeReport(
  leads: ReportLead[],
  options: {
    from: string;
    to: string;
    interval: ReportInterval;
    /** Branches of the report; also those without requests get a row. */
    branches: Array<{ id: string; name: string }>;
    /** Options of the business's forms. Any other interest was typed and stays unnamed. */
    interests: ReadonlySet<string>;
    hasSales: boolean;
  },
) {
  const { from, to, interval, branches, interests, hasSales } = options;
  const rows = leads.map((lead) => ({ lead, rank: furthestRank(lead) }));

  const byPeriod = new Map<string, Ranked[]>(
    periodStarts(from, to, interval).map((start) => [start, []]),
  );
  for (const row of rows) {
    byPeriod.get(periodStart(germanDay(row.lead.createdAt), interval))?.push(row);
  }
  const timeline = [...byPeriod].map(([start, inPeriod]): ReportPeriodRow => ({
    start,
    ...numbers(inPeriod, hasSales),
  }));

  const branchNames = new Map(branches.map((b) => [b.id, b.name]));
  const branchRows = groupRows(
    rows,
    ({ locationId }) => plain((locationId && branchNames.get(locationId)) || null),
    hasSales,
  );
  const listed = new Set(branchRows.map((row) => row.name));
  const groups: Record<ReportGroup, ReportGroupRow[]> = {
    campaign: groupRows(
      rows,
      ({ campaign, channel, channelType }) =>
        campaign ? { name: campaign, other: false, channel, channelType } : plain(null),
      hasSales,
    ),
    channel: groupRows(
      rows,
      ({ channel, channelType }) => ({ name: channel, other: false, channel, channelType }),
      hasSales,
    ),
    branch: [
      ...branchRows,
      ...branches
        .filter((b) => !listed.has(b.name))
        .map((b): ReportGroupRow => ({ ...plain(b.name), ...numbers([], hasSales) })),
    ],
    interest: groupRows(
      rows,
      ({ interest }) =>
        interest && !interests.has(interest)
          ? { ...plain(null), other: true }
          : plain(interest || null),
      hasSales,
    ),
  };
  return { totals: numbers(rows, hasSales), timeline, groups };
}
