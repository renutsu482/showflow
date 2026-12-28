import { z } from 'zod';

import { DEFAULT_WISH_DAYS, DEFAULT_WISH_TIMES, MAX_WISH_TIMES } from './branch.js';
import {
  APPOINTMENT_STATUSES,
  AUDIT_ACTIONS,
  CHANNEL_TYPES,
  isHttpsUrl,
  LEAD_SORT_FIELDS,
  LEAD_STATUSES,
  LEADS_PAGE_SIZE,
  MAX_REMINDER_HOURS,
  MAX_REMINDERS,
} from './constants.js';
import { permissionsSchema } from './permissions.js';

export const LOCALES = ['de', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const localeSchema = z.enum(LOCALES);

/** Trimmed, lower-cased email address. */
export const emailSchema = z
  .string()
  .trim()
  .max(254)
  .pipe(z.email())
  .transform((value) => value.toLowerCase());

/** Length-only policy (NIST SP 800-63B): no composition rules. */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
export const passwordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

export const uuidSchema = z.uuid();

const nameSchema = z.string().trim().min(1).max(200);

// --- Auth -------------------------------------------------------------------

export const loginBodySchema = z.object({
  email: emailSchema,
  // Not checked against the policy on login, only bounded.
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  tenantId: uuidSchema.optional(),
});
export type LoginBody = z.infer<typeof loginBodySchema>;

export const switchTenantBodySchema = z.object({ tenantId: uuidSchema });

export const forgotPasswordBodySchema = z.object({ email: emailSchema });

export const resetPasswordBodySchema = z.object({
  token: z.string().min(1).max(200),
  password: passwordSchema,
});

// --- Invitations --------------------------------------------------------------

export const createInvitationBodySchema = z.object({
  email: emailSchema,
  roleId: uuidSchema,
  locationIds: z.array(uuidSchema).max(500).default([]),
  locale: localeSchema.default('de'),
});
export type CreateInvitationBody = z.infer<typeof createInvitationBodySchema>;

export const acceptInvitationBodySchema = z.object({
  /** Required when the invited email has no account yet. */
  name: nameSchema.optional(),
  /** New password for a new account, or the current one for an existing account. */
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});

// --- Members ------------------------------------------------------------------

export const updateMemberBodySchema = z
  .object({
    roleId: uuidSchema.optional(),
    locationIds: z.array(uuidSchema).max(500).optional(),
  })
  .refine((v) => v.roleId !== undefined || v.locationIds !== undefined, {
    message: 'Nothing to update',
  });

// --- Roles --------------------------------------------------------------------

export const createRoleBodySchema = z.object({
  name: nameSchema,
  permissions: permissionsSchema,
  piiAccess: z.boolean(),
  locationScoped: z.boolean(),
});
export type CreateRoleBody = z.infer<typeof createRoleBodySchema>;

export const updateRoleBodySchema = createRoleBodySchema.partial();

// --- Locations ------------------------------------------------------------------

function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Hours before the appointment, earliest reminder first; empty: no reminders. */
const reminderHoursSchema = z
  .array(z.number().int().min(1).max(MAX_REMINDER_HOURS))
  .max(MAX_REMINDERS)
  .transform((hours) => [...new Set(hours)].sort((a, b) => b - a));

/** Local time, e.g. "15:00". */
export const timeOfDaySchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Invalid time');

/** Digits with the usual separators; parsed to E.164 by the API. */
export const phoneInputSchema = z
  .string()
  .trim()
  .min(5)
  .max(30)
  .regex(/^\+?[0-9 ()./-]+$/, 'Invalid phone number');

/** Shown to visitors of a custom form. */
const branchPhoneSchema = z.union([z.literal(''), phoneInputSchema]);
const photoUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .refine((url) => !url || isHttpsUrl(url), 'Needs an https address');
const wishDaysSchema = z
  .array(z.number().int().min(1).max(7))
  .max(7)
  .transform((days) => [...new Set(days)].sort((a, b) => a - b));
const wishTimesSchema = z
  .array(timeOfDaySchema)
  .max(MAX_WISH_TIMES)
  .transform((times) => [...new Set(times)].sort());

export const locationBodySchema = z.object({
  name: nameSchema,
  street: z.string().trim().max(200).default(''),
  postalCode: z.string().trim().max(20).default(''),
  city: z.string().trim().max(100).default(''),
  country: z
    .string()
    .trim()
    .regex(/^[A-Z]{2}$/)
    .default('DE'),
  timezone: z.string().refine(isValidTimeZone, 'Invalid time zone').default('Europe/Berlin'),
  leadContactMembershipId: uuidSchema.nullable().default(null),
  backupContactMembershipId: uuidSchema.nullable().default(null),
  escalationMinutes: z.number().int().min(1).max(1440).default(15),
  reminderHours: reminderHoursSchema.default([24]),
  phone: branchPhoneSchema.default(''),
  photoUrl: photoUrlSchema.default(''),
  wishDays: wishDaysSchema.default(DEFAULT_WISH_DAYS),
  wishTimes: wishTimesSchema.default(DEFAULT_WISH_TIMES),
});
export type LocationBody = z.infer<typeof locationBodySchema>;

export const updateLocationBodySchema = z.object({
  name: nameSchema.optional(),
  street: z.string().trim().max(200).optional(),
  postalCode: z.string().trim().max(20).optional(),
  city: z.string().trim().max(100).optional(),
  country: z
    .string()
    .trim()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  timezone: z.string().refine(isValidTimeZone, 'Invalid time zone').optional(),
  leadContactMembershipId: uuidSchema.nullable().optional(),
  backupContactMembershipId: uuidSchema.nullable().optional(),
  escalationMinutes: z.number().int().min(1).max(1440).optional(),
  reminderHours: reminderHoursSchema.optional(),
  phone: branchPhoneSchema.optional(),
  photoUrl: photoUrlSchema.optional(),
  wishDays: wishDaysSchema.optional(),
  wishTimes: wishTimesSchema.optional(),
});

// --- Query strings ----------------------------------------------------------------

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** Comma-separated list in a query string, e.g. status=new,contacted. */
export const csv = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .transform((v) => v.split(',').filter(Boolean))
    .pipe(z.array(item).max(50));

// --- Audit log ------------------------------------------------------------------

export const auditLogQuerySchema = z.object({
  action: csv(z.enum(AUDIT_ACTIONS)).optional(),
  actorId: uuidSchema.optional(),
  /** First and last day (Europe/Berlin). */
  from: isoDate.optional(),
  to: isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** Cursor: id of the last entry of the previous page. */
  before: z.coerce.number().int().positive().optional(),
});

// --- Profile and acknowledgements ---------------------------------------------------

export const updateProfileBodySchema = z.object({
  name: nameSchema.optional(),
  /** Mobile number for SMS notifications; null removes it. Normalised to E.164 by the API. */
  phone: z.string().trim().min(3).max(40).nullable().optional(),
});
export type UpdateProfileBody = z.infer<typeof updateProfileBodySchema>;

/** Acknowledge links carry the token in the URL; the app posts it in the body. */
export const ackBodySchema = z.object({
  token: z.string().min(20).max(100),
});

/** An answer to an appointment email; the time is the one the customer saw on the page. */
export const appointmentAnswerSchema = ackBodySchema.extend({ startsAt: z.iso.datetime() });

// --- Leads workspace --------------------------------------------------------------

export const leadsQuerySchema = z.object({
  status: csv(z.enum(LEAD_STATUSES)).optional(),
  locationId: csv(uuidSchema).optional(),
  channelType: csv(z.enum(CHANNEL_TYPES)).optional(),
  channel: z.string().trim().min(1).max(200).optional(),
  /** Received on or after this day (Europe/Berlin). */
  from: isoDate.optional(),
  /** Received on or before this day (Europe/Berlin). */
  to: isoDate.optional(),
  /** Name, email or phone. */
  q: z.string().trim().min(1).max(100).optional(),
  duplicates: z.enum(['include', 'exclude']).default('include'),
  /** Only requests nobody acknowledged, without cancelled ones (the dashboard's open count). */
  ack: z.enum(['open']).optional(),
  sort: z.enum(LEAD_SORT_FIELDS).default('createdAt'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(LEADS_PAGE_SIZE),
});
export type LeadsQuery = z.infer<typeof leadsQuerySchema>;

export const updateLeadBodySchema = z
  .object({
    status: z.enum(LEAD_STATUSES).optional(),
    /** Optional note when cancelling. */
    reason: z.string().trim().max(500).optional(),
    locationId: uuidSchema.optional(),
    interest: z.string().trim().max(100).nullable().optional(),
  })
  .refine((b) => b.status !== undefined || b.locationId !== undefined || b.interest !== undefined, {
    message: 'Nothing to update',
  });
export type UpdateLeadBody = z.infer<typeof updateLeadBodySchema>;

export const leadNoteBodySchema = z.object({ text: z.string().trim().min(1).max(5000) });

export const appointmentBodySchema = z
  .object({
    leadId: uuidSchema,
    locationId: uuidSchema,
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
    note: z.string().trim().max(2000).nullable().optional(),
    notifyCustomer: z.boolean().default(true),
  })
  .refine((b) => new Date(b.endsAt) > new Date(b.startsAt), {
    message: 'End must be after start',
    path: ['endsAt'],
  })
  .refine((b) => new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime() <= 12 * 3_600_000, {
    message: 'An appointment lasts at most 12 hours',
    path: ['endsAt'],
  });
export type AppointmentBody = z.input<typeof appointmentBodySchema>;

export const updateAppointmentBodySchema = z
  .object({
    locationId: uuidSchema.optional(),
    startsAt: z.iso.datetime({ offset: true }).optional(),
    endsAt: z.iso.datetime({ offset: true }).optional(),
    status: z.enum(APPOINTMENT_STATUSES).optional(),
    note: z.string().trim().max(2000).nullable().optional(),
    /** The customer's wish for another time was dealt with; the appointment stays. */
    rescheduleHandled: z.literal(true).optional(),
    notifyCustomer: z.boolean().default(true),
  })
  .refine((b) => (b.startsAt === undefined) === (b.endsAt === undefined), {
    message: 'Start and end change together',
    path: ['endsAt'],
  })
  .refine((b) => !b.startsAt || !b.endsAt || new Date(b.endsAt) > new Date(b.startsAt), {
    message: 'End must be after start',
    path: ['endsAt'],
  });
export type UpdateAppointmentBody = z.input<typeof updateAppointmentBodySchema>;

export const appointmentsQuerySchema = z
  .object({
    locationId: uuidSchema.optional(),
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
  })
  .refine((q) => new Date(q.to).getTime() - new Date(q.from).getTime() <= 62 * 86_400_000, {
    message: 'At most 62 days',
    path: ['to'],
  });
