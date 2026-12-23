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

/** Every form has these fields: without them a request cannot be routed or answered. */
export const LOCKED_FIELDS = ['locationId', 'name', 'email', 'phone'] as const;
/** Built-in fields a form can leave out. */
export const REMOVABLE_FIELDS = ['preferredDate', 'interest'] as const;
/** Own questions; the answers are stored with the lead. */
export const QUESTION_TYPES = [
  'text',
  'textarea',
  'number',
  'date',
  'select',
  'multiselect',
  'checkbox',
] as const;
/** Text between the fields, without an answer. */
export const CONTENT_TYPES = ['heading', 'paragraph'] as const;
export type FormFieldType =
  | (typeof LOCKED_FIELDS)[number]
  | (typeof REMOVABLE_FIELDS)[number]
  | (typeof QUESTION_TYPES)[number]
  | (typeof CONTENT_TYPES)[number];

export const MAX_FORM_FIELDS = 40;
export const MAX_FIELD_OPTIONS = 30;

export interface LocalText {
  de: string;
  en: string;
}

export interface FormField {
  /** Built-in fields: same as the type. Own fields: "f_" and a random part. */
  id: string;
  type: FormFieldType;
  /** Empty on built-in fields: the widget's standard text. For content: the text itself. */
  label: LocalText;
  help: LocalText;
  required: boolean;
  /** For choices. The German text is the stored value. */
  options: LocalText[];
}

/** Texts around the fields; empty means the widget's standard text. */
export interface FormTexts {
  title: LocalText;
  intro: LocalText;
  button: LocalText;
  thanksTitle: LocalText;
  thanksText: LocalText;
}

export const DEFAULT_ACCENT = '#1E5A47';

export type AnswerValue = string | number | boolean | string[];

/** Answer to an own question, as it was asked. The value is null when it is hidden. */
export interface LeadAnswer {
  fieldId: string;
  type: FormFieldType;
  label: string;
  value: AnswerValue | null;
}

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

/** Actions a tenant can find in its audit log (failed sign-ins and resets have no tenant). */
export const AUDIT_ACTIONS = [
  'auth.login',
  'auth.logout',
  'auth.switch_tenant',
  'user.profile_updated',
  'invitation.created',
  'invitation.accepted',
  'invitation.revoked',
  'member.updated',
  'member.removed',
  'role.created',
  'role.updated',
  'role.deleted',
  'location.created',
  'location.updated',
  'location.deleted',
  'form.created',
  'form.updated',
  'form.deleted',
  'webhook.created',
  'webhook.updated',
  'webhook.secret_rotated',
  'webhook.deleted',
  'lead.updated',
  'lead.exported',
  'lead.anonymized',
  'appointment.created',
  'appointment.updated',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** What a notification is about. */
export const NOTIFICATION_KINDS = [
  'new_lead',
  'escalation',
  'customer_confirmation',
  'appointment_scheduled',
  'appointment_updated',
  'appointment_cancelled',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Notifications that go to the customer; all others go to staff. */
export const CUSTOMER_NOTIFICATION_KINDS: readonly NotificationKind[] = [
  'customer_confirmation',
  'appointment_scheduled',
  'appointment_updated',
  'appointment_cancelled',
];

export const NOTIFICATION_CHANNELS = ['email', 'sms'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/** `cancelled`: no longer needed, e.g. an SMS held for quiet hours after the lead was acknowledged. */
export const NOTIFICATION_STATUSES = ['queued', 'sent', 'failed', 'cancelled'] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export const MAX_WEBHOOKS_PER_FORM = 10;

/** `cancelled`: no longer needed, e.g. the request was anonymized before it was sent. */
export const WEBHOOK_DELIVERY_STATUSES = ['queued', 'sent', 'failed', 'cancelled'] as const;
export type WebhookDeliveryStatus = (typeof WEBHOOK_DELIVERY_STATUSES)[number];

/** Local hours of the requested time windows, [start, end). */
export const TIME_WINDOW_HOURS: Record<TimeWindow, readonly [number, number]> = {
  morning: [9, 12],
  midday: [12, 14],
  afternoon: [14, 17],
  evening: [17, 20],
};

export const APPOINTMENT_STATUSES = ['scheduled', 'completed', 'no_show', 'cancelled'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Funnel position of each lead status; cancelled is outside the funnel. */
export const LEAD_STATUS_RANK: Record<LeadStatus, number> = {
  new: 0,
  contacted: 1,
  appointment: 2,
  visited: 3,
  sale: 4,
  cancelled: -1,
};

/** Columns of the leads table that can be sorted. */
export const LEAD_SORT_FIELDS = ['createdAt', 'name', 'status', 'preferredDate'] as const;
export type LeadSortField = (typeof LEAD_SORT_FIELDS)[number];

export const LEADS_PAGE_SIZE = 50;

/** What the widget shows while a form has no text of its own. Also used by the editor preview. */
export const STANDARD_TEXTS = {
  de: {
    title: 'Termin anfragen',
    intro:
      'Wählen Sie Ihre Filiale und Ihren Wunschtermin. {company} meldet sich zur Bestätigung bei Ihnen.',
    location: 'Filiale',
    preferredDate: 'Wunschtermin',
    interest: 'Interesse',
    name: 'Name',
    email: 'E-Mail',
    phone: 'Telefon',
    optional: 'optional',
    submit: 'Anfrage senden',
    successTitle: 'Vielen Dank!',
    successText: 'Ihre Anfrage ist eingegangen. Die Filiale meldet sich in Kürze bei Ihnen.',
  },
  en: {
    title: 'Request an appointment',
    intro: 'Choose your branch and preferred date. {company} will contact you to confirm.',
    location: 'Branch',
    preferredDate: 'Preferred date',
    interest: 'Interested in',
    name: 'Name',
    email: 'Email',
    phone: 'Phone',
    optional: 'optional',
    submit: 'Send request',
    successTitle: 'Thank you!',
    successText: 'We have received your request. The branch will contact you shortly.',
  },
};
