/**
 * Database schema. Column names are snake_case in the database (see `casing`
 * in drizzle.config.ts and db/client.ts).
 *
 * Global tables (no tenant_id): tenants, users, sessions, password_reset_tokens.
 * Tenant-scoped tables carry tenant_id and are protected by row level security;
 * the policies live in the hand-written SQL migration in ./drizzle.
 */
import type { Locale, Permissions, SystemRoleKey } from '@showflow/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// --- Global -----------------------------------------------------------------

export const tenants = pgTable('tenants', {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  slug: text().notNull().unique(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const users = pgTable(
  'users',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Always stored lower-cased. */
    email: text().notNull().unique(),
    name: text().notNull(),
    /** E.164, used for SMS notifications. */
    phone: text(),
    passwordHash: text().notNull(),
    locale: text().$type<Locale>().notNull().default('de'),
    lastLoginAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('users_email_lowercase', sql`${t.email} = lower(${t.email})`),
    check('users_locale_valid', sql`${t.locale} in ('de', 'en')`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    /** SHA-256 hash of the session token; the token itself is only in the cookie. */
    id: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    activeTenantId: uuid().references(() => tenants.id, { onDelete: 'set null' }),
    ip: text(),
    userAgent: text(),
    createdAt: createdAt(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.userId), index().on(t.expiresAt)],
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    tokenHash: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId)],
);

// --- Tenant-scoped ------------------------------------------------------------

export const roles = pgTable(
  'roles',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** Set for system roles only. */
    key: text().$type<SystemRoleKey>(),
    name: text().notNull(),
    isSystem: boolean().notNull().default(false),
    permissions: jsonb().$type<Permissions>().notNull(),
    piiAccess: boolean().notNull().default(false),
    locationScoped: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex().on(t.tenantId, t.name),
    uniqueIndex()
      .on(t.tenantId, t.key)
      .where(sql`${t.key} is not null`),
  ],
);

export const memberships = pgTable(
  'memberships',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleId: uuid()
      .notNull()
      .references(() => roles.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.tenantId, t.userId), index().on(t.userId), index().on(t.roleId)],
);

export const locations = pgTable(
  'locations',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    street: text().notNull().default(''),
    postalCode: text().notNull().default(''),
    city: text().notNull().default(''),
    country: text().notNull().default('DE'),
    timezone: text().notNull().default('Europe/Berlin'),
    leadContactMembershipId: uuid().references(() => memberships.id, { onDelete: 'set null' }),
    backupContactMembershipId: uuid().references(() => memberships.id, { onDelete: 'set null' }),
    escalationMinutes: integer().notNull().default(15),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex().on(t.tenantId, t.name),
    check('locations_escalation_minutes_range', sql`${t.escalationMinutes} between 1 and 1440`),
  ],
);

export const userLocationScopes = pgTable(
  'user_location_scopes',
  {
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id, { onDelete: 'cascade' }),
    locationId: uuid()
      .notNull()
      .references(() => locations.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.membershipId, t.locationId] }), index().on(t.locationId)],
);

export const invitations = pgTable(
  'invitations',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    email: text().notNull(),
    roleId: uuid()
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    locationIds: uuid()
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    locale: text().$type<Locale>().notNull().default('de'),
    tokenHash: text().notNull().unique(),
    invitedByUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    acceptedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.tenantId, t.email),
    check('invitations_email_lowercase', sql`${t.email} = lower(${t.email})`),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    /** Monotonic, so it doubles as the pagination cursor. */
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    /** Null for events outside a tenant (e.g. failed login, password reset). */
    tenantId: uuid().references(() => tenants.id, { onDelete: 'cascade' }),
    actorUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    action: text().notNull(),
    entityType: text(),
    entityId: text(),
    metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    /** Truncated: last IPv4 octet / last 80 IPv6 bits zeroed. */
    ip: text(),
    userAgent: text(),
    requestId: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.tenantId, t.createdAt), index().on(t.createdAt)],
);
