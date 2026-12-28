import { CHANNEL_TYPES, OVERVIEW_MAX_DAYS, type ChannelType } from '@showflow/shared';

import { leadsSearch } from '../../../api/hooks';
import { TIME_ZONE } from '../../../i18n/format';
import { addDays, isoDay } from '../../../lib/zoned';
import { PERIODS as LEAD_PERIODS } from '../leads/filters';

export const OVERVIEW_PERIODS = ['7d', '30d', '90d', 'month', 'lastMonth', 'custom'] as const;
/** Reports look further back. */
export const REPORT_PERIODS = ['12m', '90d', '30d', 'month', 'lastMonth', 'custom'] as const;
export type OverviewPeriod = (typeof OVERVIEW_PERIODS)[number] | (typeof REPORT_PERIODS)[number];

/** Dashboard filters, kept in the URL so a link opens the same view. */
export interface OverviewFilters {
  period: OverviewPeriod;
  /** Only for the custom period. */
  from: string;
  to: string;
  locationId: string[];
  channelType: ChannelType[];
  channel: string;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const list = (value: string | null) => (value ? value.split(',').filter(Boolean) : []);

/** Earliest first day the API accepts for a period ending on `to`. */
export const earliestFrom = (to: string) => addDays(to, -(OVERVIEW_MAX_DAYS - 1));
/** Latest last day the API accepts for a period starting on `from`. */
export const latestTo = (from: string) => addDays(from, OVERVIEW_MAX_DAYS - 1);

/** `fallback` is the period when the URL names none of `periods`, the choices of the page. */
export function parseOverviewFilters(
  params: URLSearchParams,
  fallback: OverviewPeriod = '30d',
  periods: readonly OverviewPeriod[] = OVERVIEW_PERIODS,
): OverviewFilters {
  const period = params.get('period');
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const custom = ISO_DAY.test(from) && ISO_DAY.test(to) && from <= to;
  return {
    period:
      period === 'custom'
        ? custom
          ? 'custom'
          : fallback
        : (periods.find((p) => p === period) ?? fallback),
    // A longer period would only come back as an error, so it is cut to the allowed length.
    from: custom ? (from < earliestFrom(to) ? earliestFrom(to) : from) : '',
    to: custom ? to : '',
    locationId: list(params.get('location')),
    channelType: list(params.get('type')).filter((v): v is ChannelType =>
      (CHANNEL_TYPES as readonly string[]).includes(v),
    ),
    channel: (params.get('channel') ?? '').slice(0, 200),
  };
}

export function writeOverviewFilters(
  filters: OverviewFilters,
  fallback: OverviewPeriod = '30d',
): URLSearchParams {
  const next = new URLSearchParams();
  if (filters.period !== fallback) next.set('period', filters.period);
  if (filters.period === 'custom') {
    next.set('from', filters.from);
    next.set('to', filters.to);
  }
  if (filters.locationId.length > 0) next.set('location', filters.locationId.join(','));
  if (filters.channelType.length > 0) next.set('type', filters.channelType.join(','));
  if (filters.channel) next.set('channel', filters.channel);
  return next;
}

/** True when anything differs from the view a plain /overview link opens. */
export const hasOverviewFilters = (filters: OverviewFilters, fallback?: OverviewPeriod) =>
  writeOverviewFilters(filters, fallback).toString() !== '';

/** First and last day of the period, in German time. */
export function overviewRange(
  filters: Pick<OverviewFilters, 'period' | 'from' | 'to'>,
  now = new Date(),
): { from: string; to: string } {
  const today = isoDay(now, TIME_ZONE);
  const monthStart = `${today.slice(0, 7)}-01`;
  switch (filters.period) {
    case '7d':
      return { from: addDays(today, -6), to: today };
    case '90d':
      return { from: addDays(today, -89), to: today };
    case '12m':
      // Whole months: this one and the eleven before it.
      return { from: `${addDays(monthStart, -330).slice(0, 7)}-01`, to: today };
    case 'month':
      return { from: monthStart, to: today };
    case 'lastMonth': {
      const last = addDays(monthStart, -1);
      return { from: `${last.slice(0, 7)}-01`, to: last };
    }
    case 'custom':
      return { from: filters.from, to: filters.to };
    default:
      return { from: addDays(today, -29), to: today };
  }
}

export function overviewSearch(filters: OverviewFilters, now = new Date()): string {
  return leadsSearch({
    ...overviewRange(filters, now),
    locationId: filters.locationId,
    channelType: filters.channelType,
    channel: filters.channel || undefined,
  });
}

/** The leads list with the dashboard's filters; a period it has no preset for goes as dates. */
export function leadsPath(
  filters: OverviewFilters,
  extra: Record<string, string> = {},
  now = new Date(),
): string {
  const preset = (LEAD_PERIODS as readonly string[]).includes(filters.period);
  return `/leads?${leadsSearch({
    ...extra,
    location: filters.locationId,
    type: filters.channelType,
    channel: filters.channel,
    period: preset ? filters.period : 'custom',
    ...(preset ? {} : overviewRange(filters, now)),
  })}`;
}
