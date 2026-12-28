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

/** How a request entered by staff reached the business; stored as its channel. */
export const LEAD_SOURCES_STAFF = ['phone', 'showroom', 'referral'] as const;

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
/** Not shown to visitors: the value comes from the address of the page around the form. */
export const HIDDEN_TYPES = ['hidden'] as const;
export type FormFieldType =
  | (typeof LOCKED_FIELDS)[number]
  | (typeof REMOVABLE_FIELDS)[number]
  | (typeof QUESTION_TYPES)[number]
  | (typeof CONTENT_TYPES)[number]
  | (typeof HIDDEN_TYPES)[number];

/** Fields whose answer can decide whether later fields are shown. */
export const CONDITION_SOURCES = ['interest', 'select', 'multiselect', 'checkbox'] as const;

/** Fields where a text inside the empty control makes sense. */
export const PLACEHOLDER_TYPES = ['name', 'email', 'phone', 'text', 'textarea', 'number'] as const;

/** Share of the row. Narrow neighbours that fit share one. */
export const FIELD_WIDTHS = ['full', 'half', 'third'] as const;
export type FieldWidth = (typeof FIELD_WIDTHS)[number];

/** Names of URL parameters a hidden field can read. */
export const PARAM_NAME = /^[A-Za-z0-9_.-]{1,60}$/;
export const MAX_HIDDEN_VALUE = 200;

export const MAX_FORM_FIELDS = 40;
export const MAX_FIELD_OPTIONS = 30;

export interface LocalText {
  de: string;
  en: string;
}

export interface FieldCondition {
  /** An earlier field of one of CONDITION_SOURCES. */
  fieldId: string;
  /** One of them is enough. German option texts; 'true' for a checkbox. */
  values: string[];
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
  width: FieldWidth;
  placeholder: LocalText;
  /** Hidden fields only: the URL parameter with the value. */
  param?: string;
  /** Hidden fields only: used when the address has no value. */
  defaultValue?: string;
  /** Shown only after a certain earlier answer; missing: always shown. */
  showIf?: FieldCondition | null;
}

/** Texts around the fields; empty means the widget's standard text. */
export interface FormTexts {
  title: LocalText;
  intro: LocalText;
  button: LocalText;
  thanksTitle: LocalText;
  thanksText: LocalText;
}

/** What visitors see after sending, next to the thank-you texts. */
export interface FormThanks {
  /** Fills {responseTime}, e.g. "innerhalb von 24 Stunden". Empty: the standard "in Kürze". */
  responseTime: LocalText;
  /** Lists branch, date and answers of the request. */
  showSummary: boolean;
  /** An https address the website goes to after sending; empty: stay on the page. */
  redirectUrl: string;
}

export const DEFAULT_THANKS: FormThanks = {
  responseTime: { de: '', en: '' },
  showSummary: false,
  redirectUrl: '',
};

/** Own texts of the email customers get after a request; empty: the standard text. */
export interface FormMail {
  subject: LocalText;
  /** Between the greeting and the details of the request. */
  text: LocalText;
}

export const DEFAULT_MAIL: FormMail = {
  subject: { de: '', en: '' },
  text: { de: '', en: '' },
};

/** Used while the form has no own texts; the editor shows them as placeholders. */
export const STANDARD_MAIL: FormMail = {
  subject: {
    de: 'Ihre Terminanfrage bei {company}',
    en: 'Your appointment request at {company}',
  },
  text: {
    de: 'vielen Dank für Ihre Terminanfrage. Die Filiale {branch} meldet sich bei Ihnen, um den Termin zu bestätigen.',
    en: 'thank you for your appointment request. The {branch} branch will contact you to confirm the appointment.',
  },
};

/** Members who get a copy of every request of a form, next to the branch's contacts. */
export const MAX_FORM_RECIPIENTS = 10;

/** Fills placeholders like {name}. Unknown ones stay; filled-in values are not searched again. */
export const fillText = (text: string, values: Record<string, string>): string =>
  text.replace(/\{(\w+)\}/g, (whole, key: string) =>
    Object.hasOwn(values, key) ? values[key]! : whole,
  );

export const isHttpsUrl = (value: string): boolean => {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

export const DEFAULT_ACCENT = '#1E5A47';

export const FIELD_SIZES = ['small', 'medium', 'large'] as const;
export const FORM_SPACINGS = ['tight', 'normal', 'wide'] as const;
export const FORM_FONTS = ['sans', 'serif', 'rounded'] as const;
export const LABEL_POSITIONS = ['top', 'left'] as const;
export const BUTTON_POSITIONS = ['left', 'center', 'full'] as const;

/** The look of a form, next to its accent color. Sizes are in px, colors #rrggbb. */
export interface FormDesign {
  width: number;
  fieldSize: (typeof FIELD_SIZES)[number];
  spacing: (typeof FORM_SPACINGS)[number];
  radius: number;
  font: (typeof FORM_FONTS)[number];
  fontSize: number;
  labels: (typeof LABEL_POSITIONS)[number];
  button: (typeof BUTTON_POSITIONS)[number];
  border: boolean;
  background: string;
  text: string;
  fieldBackground: string;
  fieldBorder: string;
}

export const FORM_WIDTH = { min: 400, max: 960 } as const;

/** Same values as the design tokens. */
export const DEFAULT_DESIGN: FormDesign = {
  width: 640,
  fieldSize: 'medium',
  spacing: 'normal',
  radius: 4,
  font: 'sans',
  fontSize: 14,
  labels: 'top',
  button: 'left',
  border: true,
  background: '#FFFFFF',
  text: '#333333',
  fieldBackground: '#FFFFFF',
  fieldBorder: '#EBEBEB',
};

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two #rrggbb colors. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Lowest contrast of normal text (WCAG AA). */
export const MIN_CONTRAST = 4.5;

export type AnswerValue = string | number | boolean | string[];

/**
 * Ids of the fields to show for these answers (by field id). A field that is not shown counts
 * as unanswered, so everything that depends on it is not shown either.
 */
export function visibleFields(
  fields: FormField[],
  values: Record<string, AnswerValue | null | undefined>,
): Set<string> {
  const visible = new Set<string>();
  for (const { id, showIf } of fields) {
    if (showIf) {
      const value = visible.has(showIf.fieldId) ? values[showIf.fieldId] : null;
      const given = Array.isArray(value) ? value : [String(value ?? '')];
      if (!given.some((v) => showIf.values.includes(v))) continue;
    }
    visible.add(id);
  }
  return visible;
}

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
  /** From the frame: names of the URL parameters its hidden fields read. */
  params: 'showflow:params',
  /** The loader's answer: the values of those that are in the address. */
  values: 'showflow:values',
  /** From the form editor to the preview page: the unsaved form, or its thank-you page. */
  preview: 'showflow:preview',
  /** From the frame of a popup: the visitor closes it. */
  close: 'showflow:close',
  /** To the frame of a popup: it is on screen, also when it is opened again. */
  opened: 'showflow:opened',
} as const;

/** Between the form page and the page inside it that runs a custom form's code. */
export const CUSTOM_MESSAGE = {
  /** From the code's page: ready for the code. */
  hello: 'showflow:custom:hello',
  /** The answer: the code and what `window.showflow` tells it. */
  code: 'showflow:custom:code',
  loaded: 'showflow:custom:loaded',
  failed: 'showflow:custom:failed',
  size: 'showflow:custom:size',
  submit: 'showflow:custom:submit',
  result: 'showflow:custom:result',
  close: 'showflow:custom:close',
  opened: 'showflow:custom:opened',
} as const;

/**
 * Rights of the page that runs a custom form's code. Never allow-same-origin: without it the
 * code has no cookies, no storage and no access to the page around it.
 */
export const CODE_SANDBOX = 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox';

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
  'form.recipients_updated',
  'webhook.created',
  'webhook.updated',
  'webhook.secret_rotated',
  'webhook.deleted',
  'lead.created',
  'lead.updated',
  'lead.exported',
  'lead.anonymized',
  'appointment.created',
  'appointment.updated',
  'follow_up.created',
  'follow_up.updated',
  'sales.imported',
  'sales.import_undone',
  'sale.reviewed',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** What a notification is about. */
export const NOTIFICATION_KINDS = [
  'new_lead',
  /** For extra recipients of the form; without an acknowledge link. */
  'new_lead_copy',
  'escalation',
  'customer_confirmation',
  'appointment_scheduled',
  'appointment_updated',
  'appointment_cancelled',
  'appointment_reminder',
  /** To the branch: what the customer did with the link in the email. */
  'customer_cancelled',
  'customer_reschedule',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Notifications that go to the customer; all others go to staff. */
export const CUSTOMER_NOTIFICATION_KINDS: readonly NotificationKind[] = [
  'customer_confirmation',
  'appointment_scheduled',
  'appointment_updated',
  'appointment_cancelled',
  'appointment_reminder',
];

/** Reminder times of a branch, in hours before the appointment. */
export const MAX_REMINDERS = 3;
export const MAX_REMINDER_HOURS = 14 * 24;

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

/** `cancelled`: closed without being done, e.g. because the request was sold or cancelled. */
export const FOLLOW_UP_STATUSES = ['open', 'done', 'cancelled'] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];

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
    successText: 'Ihre Anfrage ist eingegangen. Die Filiale meldet sich {responseTime} bei Ihnen.',
    responseTime: 'in Kürze',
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
    successText: 'We have received your request. The branch will contact you {responseTime}.',
    responseTime: 'shortly',
  },
};
