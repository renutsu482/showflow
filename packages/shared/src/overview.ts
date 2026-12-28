import { z } from 'zod';

import { CHANNEL_TYPES, type ChannelType, type LeadStatus, type TimeWindow } from './constants.js';
import { csv, isoDate, uuidSchema } from './schemas.js';

/** Longest period one overview request may cover. */
export const OVERVIEW_MAX_DAYS = 366;
/** Period when the request names none: the last 30 days including today. */
export const OVERVIEW_DEFAULT_DAYS = 30;
export const OVERVIEW_RECENT_LIMIT = 10;

export const FUNNEL_STAGES = ['requests', 'appointments', 'visited', 'sales'] as const;
export type FunnelStage = (typeof FUNNEL_STAGES)[number];

export const overviewQuerySchema = z
  .object({
    /** First day (Europe/Berlin), by the day the request was received. */
    from: isoDate.optional(),
    /** Last day, inclusive. */
    to: isoDate.optional(),
    locationId: csv(uuidSchema).optional(),
    channelType: csv(z.enum(CHANNEL_TYPES)).optional(),
    channel: z.string().trim().min(1).max(200).optional(),
  })
  .refine((q) => Boolean(q.from) === Boolean(q.to), {
    message: 'from and to must be given together',
    path: ['to'],
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: 'to must not be before from',
    path: ['to'],
  });
export type OverviewQuery = z.infer<typeof overviewQuerySchema>;

export type TypeCounts = Record<ChannelType, number>;

/** Net revenue from matched sales. Null as long as the business has no sales. */
export interface OverviewRevenue {
  amount: number;
  currency: string;
}

export interface OverviewTotals {
  requests: number;
  appointments: number;
  visited: number;
  sales: number;
  /** Sales per request, 0..1. Null without requests. */
  closeRate: number | null;
  /** Median minutes until a request was acknowledged, counted in active hours. */
  responseMinutes: number | null;
}

export interface OverviewKpis extends OverviewTotals {
  /** Requests of the period nobody has acknowledged yet (not cancelled). */
  openUnacknowledged: number;
  revenue: OverviewRevenue | null;
  /** The period of the same length right before this one. */
  previous: OverviewTotals;
}

export interface OverviewFunnelStage {
  stage: FunnelStage;
  total: number;
  byType: TypeCounts;
}

export interface OverviewChannelRow {
  channel: string;
  channelType: ChannelType;
  requests: number;
  appointments: number;
  visited: number;
  sales: number;
  revenue: OverviewRevenue | null;
}

export interface OverviewBranchRow {
  locationId: string;
  name: string;
  requests: number;
  appointments: number;
  visited: number;
  sales: number;
  responseMinutes: number | null;
  /** Share acknowledged within the branch's escalation time, 0..1. */
  acknowledgedInTimeRate: number | null;
  escalated: number;
  revenue: OverviewRevenue | null;
}

export interface OverviewRecentLead {
  id: string;
  name: string;
  status: LeadStatus;
  locationName: string | null;
  channel: string;
  channelType: ChannelType;
  preferredDate: string | null;
  timeWindow: TimeWindow | null;
  preferredTime: string | null;
  duplicateOfLeadId: string | null;
  acknowledgedAt: string | null;
  escalatedAt: string | null;
  createdAt: string;
}

export interface Overview {
  range: { from: string; to: string; previousFrom: string; previousTo: string };
  /** Hours in which response time counts, in each branch's time zone. */
  activeHours: { fromHour: number; toHour: number };
  kpis: OverviewKpis;
  funnel: OverviewFunnelStage[];
  channels: OverviewChannelRow[];
  branches: OverviewBranchRow[];
  recent: OverviewRecentLead[];
}
