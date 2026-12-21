// Shared types, zod schemas and channel classification live here.
// Populated from Phase 1 onwards.

export const LEAD_STATUSES = [
  'new',
  'contacted',
  'appointment',
  'visited',
  'sale',
  'cancelled',
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const CHANNEL_TYPES = ['paid', 'organic', 'direct'] as const;

export type ChannelType = (typeof CHANNEL_TYPES)[number];
