import {
  CHANNEL_TYPES,
  LEAD_SORT_FIELDS,
  LEAD_STATUSES,
  type ChannelType,
  type LeadSortField,
  type LeadStatus,
} from '@showflow/shared';

import { leadsSearch } from '../../../api/hooks';
import { TIME_ZONE } from '../../../i18n/format';
import { addDays, isoDay } from '../../../lib/zoned';

export const PERIODS = ['all', 'today', '7d', '30d', 'month'] as const;
/** "custom" comes from dashboard links only; the menu offers the presets. */
export type Period = (typeof PERIODS)[number] | 'custom';

export type LeadView = 'table' | 'board';

/** View state kept in the URL, so a link opens the same view. */
export interface LeadFilters {
  view: LeadView;
  status: LeadStatus[];
  locationId: string[];
  channelType: ChannelType[];
  period: Period;
  /** Only for the custom period. */
  from: string;
  to: string;
  /** One channel, e.g. "google". */
  channel: string;
  /** Only requests that still need an acknowledgement. */
  open: boolean;
  q: string;
  hideRepeats: boolean;
  sort: LeadSortField;
  dir: 'asc' | 'desc';
  page: number;
}

export const DEFAULT_FILTERS: LeadFilters = {
  view: 'table',
  status: [],
  locationId: [],
  channelType: [],
  period: 'all',
  from: '',
  to: '',
  channel: '',
  open: false,
  q: '',
  hideRepeats: false,
  sort: 'createdAt',
  dir: 'desc',
  page: 1,
};

/** Adds or removes one value of a multi-select filter. */
export function toggle<T>(values: T[], value: T): T[] {
  return values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
}

/** Chip text of a multi-select filter: its name, the one chosen value, or "Name: 3". */
export function filterSummary(
  values: string[],
  label: (value: string) => string,
  name: string,
): string {
  return values.length === 0
    ? name
    : values.length === 1
      ? label(values[0]!)
      : `${name}: ${values.length}`;
}

function list<T extends string>(value: string | null, allowed: readonly T[]): T[] {
  if (!value) return [];
  return value.split(',').filter((v): v is T => (allowed as readonly string[]).includes(v));
}

const UUID = /^[0-9a-f-]{36}$/i;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function parseFilters(params: URLSearchParams): LeadFilters {
  const sort = params.get('sort');
  const period = params.get('period');
  const page = Number(params.get('page'));
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const custom = period === 'custom' && ISO_DAY.test(from) && ISO_DAY.test(to) && from <= to;
  return {
    view: params.get('view') === 'board' ? 'board' : 'table',
    status: list(params.get('status'), LEAD_STATUSES),
    locationId: (params.get('location') ?? '').split(',').filter((v) => UUID.test(v)),
    channelType: list(params.get('type'), CHANNEL_TYPES),
    period: custom
      ? 'custom'
      : (PERIODS as readonly string[]).includes(period ?? '')
        ? (period as Period)
        : 'all',
    from: custom ? from : '',
    to: custom ? to : '',
    channel: (params.get('channel') ?? '').slice(0, 200),
    open: params.get('ack') === 'open',
    q: (params.get('q') ?? '').slice(0, 100),
    hideRepeats: params.get('repeats') === 'hide',
    sort: (LEAD_SORT_FIELDS as readonly string[]).includes(sort ?? '')
      ? (sort as LeadSortField)
      : DEFAULT_FILTERS.sort,
    dir: params.get('dir') === 'asc' ? 'asc' : 'desc',
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

/** Writes the filters into the URL, leaving defaults and other params (e.g. lead) alone. */
export function writeFilters(params: URLSearchParams, filters: LeadFilters): URLSearchParams {
  const next = new URLSearchParams(params);
  const set = (key: string, value: string, fallback = '') => {
    if (value === fallback) next.delete(key);
    else next.set(key, value);
  };
  set('view', filters.view, 'table');
  set('status', filters.status.join(','));
  set('location', filters.locationId.join(','));
  set('type', filters.channelType.join(','));
  set('period', filters.period, 'all');
  set('from', filters.period === 'custom' ? filters.from : '');
  set('to', filters.period === 'custom' ? filters.to : '');
  set('channel', filters.channel);
  set('ack', filters.open ? 'open' : '');
  set('q', filters.q);
  set('repeats', filters.hideRepeats ? 'hide' : '');
  set('sort', filters.sort, DEFAULT_FILTERS.sort);
  set('dir', filters.dir, DEFAULT_FILTERS.dir);
  set('page', String(filters.page), '1');
  return next;
}

/** Date range of a period, in German days. */
export function periodRange(
  { period, from, to }: Pick<LeadFilters, 'period' | 'from' | 'to'>,
  now = new Date(),
): { from?: string; to?: string } {
  const today = isoDay(now, TIME_ZONE);
  switch (period) {
    case 'custom':
      return { from, to };
    case 'today':
      return { from: today, to: today };
    case '7d':
      return { from: addDays(today, -6), to: today };
    case '30d':
      return { from: addDays(today, -29), to: today };
    case 'month':
      return { from: `${today.slice(0, 8)}01`, to: today };
    default:
      return {};
  }
}

/** Query string for the leads API. */
export function apiSearch(filters: LeadFilters, options: { paged: boolean }): string {
  return leadsSearch({
    // The board's columns are the statuses, and its toolbar has no status filter.
    status: options.paged ? filters.status : [],
    locationId: filters.locationId,
    channelType: filters.channelType,
    q: filters.q.trim() || undefined,
    duplicates: filters.hideRepeats ? 'exclude' : undefined,
    channel: filters.channel || undefined,
    ack: filters.open ? 'open' : undefined,
    ...periodRange(filters),
    ...(options.paged ? { sort: filters.sort, dir: filters.dir, page: filters.page } : {}),
  });
}

/** Every filter off; view and sort stay. */
export const NO_FILTERS = {
  status: [],
  locationId: [],
  channelType: [],
  period: 'all',
  channel: '',
  open: false,
  q: '',
  hideRepeats: false,
  page: 1,
} satisfies Partial<LeadFilters>;

export function activeFilterCount(filters: LeadFilters): number {
  return (
    (filters.view === 'table' && filters.status.length > 0 ? 1 : 0) +
    (filters.locationId.length > 0 ? 1 : 0) +
    (filters.channelType.length > 0 ? 1 : 0) +
    (filters.period !== 'all' ? 1 : 0) +
    (filters.channel ? 1 : 0) +
    (filters.open ? 1 : 0) +
    (filters.q ? 1 : 0) +
    (filters.hideRepeats ? 1 : 0)
  );
}
