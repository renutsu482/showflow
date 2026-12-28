import type { TFunction } from 'i18next';
import {
  REPORT_GROUPS,
  REPORT_INTERVALS,
  type ReportGroup,
  type ReportGroupRow,
  type ReportInterval,
  type ReportNumbers,
} from '@showflow/shared';

import { formatDate } from '../../../i18n/format';
import { channelName } from '../leads/LeadBits';

export const MEASURES = ['requests', 'appointments', 'visited', 'sales', 'revenue'] as const;
export type Measure = (typeof MEASURES)[number];

const oneOf = <T extends string>(values: readonly T[], value: string | null, fallback: T): T =>
  values.find((v) => v === value) ?? fallback;

/** What the page shows besides the filters, also from the URL. */
export function parseView(params: URLSearchParams): {
  by: ReportGroup;
  interval: ReportInterval;
  measure: Measure;
} {
  return {
    by: oneOf(REPORT_GROUPS, params.get('by'), 'campaign'),
    interval: oneOf(REPORT_INTERVALS, params.get('interval'), 'month'),
    measure: oneOf(MEASURES, params.get('measure'), 'requests'),
  };
}

export const valueOf = (row: ReportNumbers, measure: Measure): number =>
  measure === 'revenue' ? (row.revenue?.amount ?? 0) : row[measure];

export const formatDay = (iso: string) => formatDate(`${iso}T12:00:00Z`);

/** ISO week number of a Monday: the week belongs to the year of its Thursday. */
export function isoWeek(monday: string): number {
  const thursday = new Date(`${monday}T00:00:00Z`);
  thursday.setUTCDate(thursday.getUTCDate() + 3);
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return Math.floor((thursday.getTime() - yearStart) / (7 * 86_400_000)) + 1;
}

/** "12.2026" or "21.12.2026 (KW 52)". */
export const periodName = (t: TFunction, start: string, interval: ReportInterval) =>
  interval === 'month'
    ? `${start.slice(5, 7)}.${start.slice(0, 4)}`
    : t('reports.weekOf', { week: isoWeek(start), day: formatDay(start) });

/** Short form for the axis: "12.26" or "KW 52" without the word. */
export const periodTick = (start: string, interval: ReportInterval) =>
  interval === 'month' ? `${start.slice(5, 7)}.${start.slice(2, 4)}` : String(isoWeek(start));

export function groupName(t: TFunction, by: ReportGroup, row: ReportGroupRow): string {
  if (row.other) return t('reports.otherInterest');
  if (row.name === null) return t(`reports.none.${by}`);
  return by === 'channel' && row.channelType
    ? channelName(t, row.name, [row.channelType])
    : row.name;
}

/** Evenly spaced round values from 0 up to at least `max`, at most five of them. */
export function axisTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  // Counts have no halves, so a step is never below 1.
  const step = Math.max(1, [1, 2, 5, 10].find((f) => f * power >= rough)! * power);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}
