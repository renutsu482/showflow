import { CHANNEL_TYPES, OVERVIEW_MAX_DAYS, type ChannelType } from '@showflow/shared';

import { leadsSearch } from '../../../api/hooks';
import { TIME_ZONE } from '../../../i18n/format';
import { addDays, isoDay } from '../../../lib/zoned';
import { PERIODS as LEAD_PERIODS } from '../leads/filters';

export const OVERVIEW_PERIODS = ['7d', '30d', '90d', 'month', 'lastMonth', 'custom'] as const;
export type OverviewPeriod = (typeof OVERVIEW_PERIODS)[number];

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

export function parseOverviewFilters(params: URLSearchParams): OverviewFilters {
  const period = params.get('period');
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const custom = ISO_DAY.test(from) && ISO_DAY.test(to) && from <= to;
  return {
    period:
      period === 'custom'
        ? custom
          ? 'custom'
          : '30d'
        : (OVERVIEW_PERIODS as readonly string[]).includes(period ?? '')
          ? (period as OverviewPeriod)
          : '30d',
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

export function writeOverviewFilters(filters: OverviewFilters): URLSearchParams {
  const next = new URLSearchParams();
  if (filters.period !== '30d') next.set('period', filters.period);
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
export const hasOverviewFilters = (filters: OverviewFilters) =>
  writeOverviewFilters(filters).toString() !== '';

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

/**
 * The leads list with the dashboard's branch and type filters.
 * shortcut: the period carries over only when the leads list has the same preset, and the
 * channel not at all; give the leads list a date range and a channel filter to close the gap.
 */
export function leadsPath(filters: OverviewFilters, extra: Record<string, string> = {}): string {
  const search = leadsSearch({
    ...extra,
    location: filters.locationId,
    type: filters.channelType,
    period: (LEAD_PERIODS as readonly string[]).includes(filters.period)
      ? filters.period
      : undefined,
  });
  return search ? `/leads?${search}` : '/leads';
}
