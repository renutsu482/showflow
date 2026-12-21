import { z } from 'zod';

import {
  CONSENT_KINDS,
  DEFAULT_INTEREST_OPTIONS,
  TIME_WINDOWS,
  type Attribution,
} from './constants.js';
import { emailSchema, localeSchema, uuidSchema } from './schemas.js';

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

const fieldSettingSchema = z.object({
  enabled: z.boolean(),
  required: z.boolean(),
});

export const formFieldsSchema = z.object({
  preferredDate: fieldSettingSchema,
  interest: fieldSettingSchema,
});
export type FormFields = z.infer<typeof formFieldsSchema>;

export const DEFAULT_FORM_FIELDS: FormFields = {
  preferredDate: { enabled: true, required: false },
  interest: { enabled: true, required: false },
};

const interestOptionsSchema = z
  .array(z.string().trim().min(1).max(60))
  .max(20)
  .transform((values) => [...new Set(values)]);

export const formBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  active: z.boolean().default(true),
  allowedOrigins: originListSchema.default([]),
  privacyPolicyUrl: httpUrlSchema,
  fields: formFieldsSchema.default(DEFAULT_FORM_FIELDS),
  interestOptions: interestOptionsSchema.default([...DEFAULT_INTEREST_OPTIONS]),
});
export type FormBody = z.infer<typeof formBodySchema>;

export const updateFormBodySchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  active: z.boolean().optional(),
  allowedOrigins: originListSchema.optional(),
  privacyPolicyUrl: httpUrlSchema.optional(),
  fields: formFieldsSchema.optional(),
  interestOptions: interestOptionsSchema.optional(),
});

// --- Lead intake ------------------------------------------------------------------

const optionalText = (max: number) =>
  z
    .string()
    .max(max * 4)
    .nullish()
    .transform((value) => value?.trim().slice(0, max) || null);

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

/** Digits with the usual separators; parsed to E.164 by the API. */
export const phoneInputSchema = z
  .string()
  .trim()
  .min(5)
  .max(30)
  .regex(/^\+?[0-9 ()./-]+$/, 'Invalid phone number');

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
  interest: optionalText(100),
  name: z.string().trim().min(1).max(200),
  email: emailSchema,
  phone: phoneInputSchema,
  consents: z.object({
    privacy: z.literal(true),
    marketing: z.boolean().default(false),
    sms: z.boolean().default(false),
  }),
  /** Versions of the consent texts the customer saw. */
  consentTextIds: z.object(
    Object.fromEntries(CONSENT_KINDS.map((kind) => [kind, uuidSchema])) as Record<
      (typeof CONSENT_KINDS)[number],
      typeof uuidSchema
    >,
  ),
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
