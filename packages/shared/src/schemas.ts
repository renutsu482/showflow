import { z } from 'zod';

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
});

// --- Audit log ------------------------------------------------------------------

export const auditLogQuerySchema = z.object({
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
