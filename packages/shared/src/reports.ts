import { z } from 'zod';

import type { ChannelType } from './constants.js';
import { overviewQuerySchema, type OverviewRevenue } from './overview.js';

export const REPORT_INTERVALS = ['month', 'week'] as const;
export type ReportInterval = (typeof REPORT_INTERVALS)[number];

export const REPORT_GROUPS = ['campaign', 'channel', 'branch', 'interest'] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];

export const reportQuerySchema = overviewQuerySchema.and(
  z.object({ interval: z.enum(REPORT_INTERVALS).default('month') }),
);
export type ReportQuery = z.infer<typeof reportQuerySchema>;

export interface ReportNumbers {
  requests: number;
  appointments: number;
  visited: number;
  sales: number;
  /** Sales per request, 0..1. Null without requests. */
  closeRate: number | null;
  /** Null as long as the business has no sales. */
  revenue: OverviewRevenue | null;
}

export interface ReportPeriodRow extends ReportNumbers {
  /** First day of the month or week (Monday); can be before the first day of the report. */
  start: string;
}

export interface ReportGroupRow extends ReportNumbers {
  /** Campaign, channel, branch or interest; null when the request has none. */
  name: string | null;
  /** Interests that are no option of a form, taken together: staff can type them freely. */
  other: boolean;
  /** Only for campaigns and channels. */
  channel: string | null;
  channelType: ChannelType | null;
}

export interface Report {
  range: { from: string; to: string };
  interval: ReportInterval;
  totals: ReportNumbers;
  /** Every month or week of the period, also those without requests. */
  timeline: ReportPeriodRow[];
  groups: Record<ReportGroup, ReportGroupRow[]>;
}
