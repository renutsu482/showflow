/**
 * Plain constants without runtime dependencies. The widget imports this
 * module directly (`@showflow/shared/constants`) so its bundle stays free of zod.
 */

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

/** Preferred time of day for a requested appointment. */
export const TIME_WINDOWS = ['morning', 'midday', 'afternoon', 'evening'] as const;
export type TimeWindow = (typeof TIME_WINDOWS)[number];

/** Each consent is recorded separately (DSGVO). Privacy consent is required. */
export const CONSENT_KINDS = ['privacy', 'marketing', 'sms'] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];

/** Form fields that a tenant can switch on or off and make required. */
export const OPTIONAL_FORM_FIELDS = ['preferredDate', 'interest'] as const;
export type OptionalFormField = (typeof OPTIONAL_FORM_FIELDS)[number];

/** How far ahead a customer may request an appointment. */
export const MAX_PREFERRED_DATE_DAYS = 365;

export const DEFAULT_INTEREST_OPTIONS = [
  'Küche',
  'Wohnzimmer',
  'Esszimmer',
  'Schlafzimmer',
  'Sonstiges',
] as const;

/** Attribution captured on the page that embeds the widget. */
export interface Attribution {
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  gclid?: string | null;
  fbclid?: string | null;
  referrer?: string | null;
  landingPage?: string | null;
}

/** Query parameters read from the landing page URL, keyed by attribution field. */
export const ATTRIBUTION_PARAMS = {
  utmSource: 'utm_source',
  utmMedium: 'utm_medium',
  utmCampaign: 'utm_campaign',
  utmContent: 'utm_content',
  utmTerm: 'utm_term',
  gclid: 'gclid',
  fbclid: 'fbclid',
} as const satisfies Partial<Record<keyof Attribution, string>>;

/** Messages exchanged between the loader script and the form iframe. */
export const WIDGET_MESSAGE = {
  ready: 'showflow:ready',
  attribution: 'showflow:attribution',
  resize: 'showflow:resize',
  submitted: 'showflow:submitted',
} as const;
