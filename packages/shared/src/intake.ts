import { z } from 'zod';

import {
  type ConsentKind,
  DEFAULT_ACCENT,
  DEFAULT_DESIGN,
  DEFAULT_MAIL,
  DEFAULT_THANKS,
  LEAD_SOURCES_STAFF,
  MAX_FIELD_OPTIONS,
  MAX_FORM_FIELDS,
  MAX_FORM_RECIPIENTS,
  TIME_WINDOWS,
  type Attribution,
} from './constants.js';
import {
  accentColorSchema,
  DEFAULT_FORM_FIELDS,
  EMPTY_FORM_TEXTS,
  formDesignSchema,
  formFieldListSchema,
  formMailSchema,
  formTextsSchema,
  formThanksSchema,
} from './form-fields.js';
import {
  appointmentAnswerSchema,
  emailSchema,
  localeSchema,
  phoneInputSchema,
  timeOfDaySchema,
  uuidSchema,
} from './schemas.js';

// --- Origins ------------------------------------------------------------------

/**
 * Normalises user input like "www.example.de", "https://example.de/kontakt"
 * or "http://localhost:5174" to an origin. Returns null for anything that is
 * not an http(s) host.
 */
export function normalizeOrigin(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.hostname || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

const originListSchema = z
  .array(z.string().max(300))
  .max(20)
  .transform((values, ctx) => {
    const origins: string[] = [];
    for (const value of values) {
      if (!value.trim()) continue;
      const origin = normalizeOrigin(value);
      if (!origin) {
        ctx.addIssue({ code: 'custom', message: `Invalid domain: ${value}` });
        return z.NEVER;
      }
      if (!origins.includes(origin)) origins.push(origin);
    }
    return origins;
  });

const httpUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .pipe(z.url({ protocol: /^https?$/ }));

// --- Forms ----------------------------------------------------------------------

export const formBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  active: z.boolean().default(true),
  allowedOrigins: originListSchema.default([]),
  privacyPolicyUrl: httpUrlSchema,
  fields: formFieldListSchema.default(DEFAULT_FORM_FIELDS),
  texts: formTextsSchema.default(EMPTY_FORM_TEXTS),
  accentColor: accentColorSchema.default(DEFAULT_ACCENT),
  design: formDesignSchema.default(DEFAULT_DESIGN),
  thanks: formThanksSchema.default(DEFAULT_THANKS),
  mail: formMailSchema.default(DEFAULT_MAIL),
  /** Drawn by the business's own code (see custom-form.ts); cannot be changed later. */
  custom: z.boolean().default(false),
});
/** The settings people edit; `custom` is decided when the form is created. */
export type FormBody = Omit<z.infer<typeof formBodySchema>, 'custom'>;

export const updateFormBodySchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  active: z.boolean().optional(),
  allowedOrigins: originListSchema.optional(),
  privacyPolicyUrl: httpUrlSchema.optional(),
  fields: formFieldListSchema.optional(),
  texts: formTextsSchema.optional(),
  accentColor: accentColorSchema.optional(),
  design: formDesignSchema.optional(),
  thanks: formThanksSchema.optional(),
  mail: formMailSchema.optional(),
});

/** The whole list of members who get a copy of the form's requests. */
export const formRecipientsBodySchema = z.object({
  membershipIds: z
    .array(uuidSchema)
    .max(MAX_FORM_RECIPIENTS)
    .refine((ids) => new Set(ids).size === ids.length, 'Members must differ'),
});

// --- Lead intake ------------------------------------------------------------------

/** Drops what PostgreSQL cannot store and nobody can see or type: NUL and half emojis. */
export const storable = (value: string) => value.replace(/[\0\p{Cs}]/gu, '');

const optionalText = (max: number) =>
  z
    .string()
    .max(max * 4)
    .nullish()
    .transform((value) => (value && storable(value).trim().slice(0, max)) || null);

export const attributionSchema = z.object({
  utmSource: optionalText(200),
  utmMedium: optionalText(200),
  utmCampaign: optionalText(200),
  utmContent: optionalText(200),
  utmTerm: optionalText(200),
  gclid: optionalText(300),
  fbclid: optionalText(300),
  referrer: optionalText(2000),
  landingPage: optionalText(2000),
}) satisfies z.ZodType<Attribution, unknown>;

export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date');

export const leadIntakeBodySchema = z.object({
  /** Signed load time of the form (time-to-submit check). */
  token: z.string().min(1).max(200),
  /** Honeypot: hidden from people, filled by bots. */
  website: z.string().max(500).default(''),
  /** Origin of the page that embeds the widget, reported by the loader. */
  parentOrigin: z.string().max(300),
  locale: localeSchema.default('de'),
  locationId: uuidSchema,
  preferredDate: isoDateSchema.nullish().transform((v) => v ?? null),
  timeWindow: z
    .enum(TIME_WINDOWS)
    .nullish()
    .transform((v) => v ?? null),
  /** Exact local time from the times of the branch; only custom forms ask for it. */
  preferredTime: timeOfDaySchema.nullish().transform((v) => v ?? null),
  interest: optionalText(100),
  /** Answers to own questions by field id; checked against the form by the API. */
  answers: z
    .record(
      z.string().max(30),
      z.union([
        z.string().max(8000),
        z.number(),
        z.boolean(),
        z.array(z.string().max(200)).max(MAX_FIELD_OPTIONS),
      ]),
    )
    .refine((answers) => Object.keys(answers).length <= MAX_FORM_FIELDS, 'Too many answers')
    .default({}),
  /**
   * Values of hidden fields by field id. The visitor cannot see or correct them, so nothing
   * in here may refuse the request.
   */
  hidden: z.record(z.string(), z.unknown()).catch({}),
  name: z.string().transform(storable).pipe(z.string().trim().min(1).max(200)),
  email: emailSchema,
  phone: phoneInputSchema,
  consents: z.object({
    privacy: z.literal(true),
    marketing: z.boolean().default(false),
    sms: z.boolean().default(false),
  }),
  /** Versions of the consent texts the customer saw; a custom form may leave out two of them. */
  consentTextIds: z.object({
    privacy: uuidSchema,
    marketing: uuidSchema.optional(),
    sms: uuidSchema.optional(),
  } satisfies Record<ConsentKind, unknown>),
  attribution: attributionSchema.default({
    utmSource: null,
    utmMedium: null,
    utmCampaign: null,
    utmContent: null,
    utmTerm: null,
    gclid: null,
    fbclid: null,
    referrer: null,
    landingPage: null,
  }),
});
export type LeadIntakeBody = z.infer<typeof leadIntakeBodySchema>;

/** Empty, or the value as the widget would accept it. */
const optionalContact = (schema: z.ZodType<string, string>) =>
  z
    .string()
    .trim()
    .pipe(z.union([z.literal(''), schema]))
    .default('');

/** A customer who phoned or walked in, recorded by staff. */
export const staffLeadBodySchema = z
  .object({
    locationId: uuidSchema,
    name: leadIntakeBodySchema.shape.name,
    email: optionalContact(emailSchema),
    phone: optionalContact(phoneInputSchema),
    source: z.enum(LEAD_SOURCES_STAFF),
    interest: leadIntakeBodySchema.shape.interest,
    note: z
      .string()
      .trim()
      .max(5000)
      .nullish()
      .transform((value) => (value && storable(value).trim()) || null),
  })
  .refine((body) => body.email || body.phone, {
    path: ['phone'],
    message: 'A phone number or an email address is required',
  });
export type StaffLeadBody = z.infer<typeof staffLeadBodySchema>;

/** The customer asks for another time, with the token from the appointment email. */
export const rescheduleBodySchema = appointmentAnswerSchema.extend({
  day: z.iso.date(),
  timeWindow: z.enum(TIME_WINDOWS).nullable().default(null),
  message: z
    .string()
    .max(1000)
    .transform((value) => storable(value).trim() || null)
    .nullable()
    .default(null),
});
export type RescheduleBody = z.input<typeof rescheduleBodySchema>;
