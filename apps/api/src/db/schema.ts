/**
 * Database schema. Column names are snake_case in the database (see `casing`
 * in drizzle.config.ts and db/client.ts).
 *
 * Global tables (no tenant_id): tenants, users, sessions, password_reset_tokens.
 * Tenant-scoped tables carry tenant_id and are protected by row level security;
 * the policies live in the hand-written SQL migration in ./drizzle.
 */
import type {
  AppointmentStatus,
  ChannelType,
  ConsentKind,
  FollowUpStatus,
  FormDesign,
  FormField,
  FormMail,
  FormTexts,
  FormThanks,
  LeadAnswer,
  LeadStatus,
  Locale,
  NotificationChannel,
  NotificationKind,
  NotificationStatus,
  Permissions,
  SaleMatchedBy,
  SaleMatchStatus,
  SystemRoleKey,
  TimeWindow,
  WebhookDeliveryStatus,
} from '@showflow/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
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
    /** Last day the morning email about due follow-ups was queued. */
    followUpDigestOn: date(),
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
    /** Hours before an appointment at which the customer is reminded; empty: never. */
    reminderHours: integer()
      .array()
      .notNull()
      .default(sql`'{24}'`),
    /** Shown to visitors of a custom form. */
    phone: text().notNull().default(''),
    photoUrl: text().notNull().default(''),
    /** ISO days and local times customers may wish for; see wishTimes in the shared package. */
    wishDays: integer()
      .array()
      .notNull()
      .default(sql`'{1,2,3,4,5,6}'`),
    wishTimes: text()
      .array()
      .notNull()
      .default(sql`'{10:00,12:00,14:00,16:00}'`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex().on(t.tenantId, t.name),
    check('locations_escalation_minutes_range', sql`${t.escalationMinutes} between 1 and 1440`),
    check('locations_reminder_hours', sql`cardinality(${t.reminderHours}) <= 3`),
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

// --- Widget and leads ----------------------------------------------------------

/**
 * Versioned consent texts shown in the widget. Global (no tenant): the
 * placeholder {company} is filled with the tenant name, and every lead consent
 * stores the exact rendered text. Rows are never changed; a new wording is a
 * new version.
 */
export const consentTexts = pgTable(
  'consent_texts',
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: text().$type<ConsentKind>().notNull(),
    locale: text().$type<Locale>().notNull(),
    version: integer().notNull(),
    body: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex().on(t.kind, t.locale, t.version),
    check('consent_texts_kind', sql`${t.kind} in ('privacy', 'marketing', 'sms')`),
  ],
);

/** Widget configuration; one tenant can embed several forms (e.g. per website). */
export const forms = pgTable(
  'forms',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** Public identifier used in the embed code. Not a secret. */
    publicKey: text().notNull().unique(),
    name: text().notNull(),
    active: boolean().notNull().default(true),
    /** Origins (scheme, host, port) allowed to embed the form. */
    allowedOrigins: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    privacyPolicyUrl: text().notNull(),
    /** In display order, see formFieldListSchema. */
    fields: jsonb().$type<FormField[]>().notNull(),
    texts: jsonb().$type<FormTexts>().notNull(),
    /** DEFAULT_ACCENT; written out because drizzle-kit cannot load the shared package. */
    accentColor: text().notNull().default('#1E5A47'),
    /** DEFAULT_DESIGN, written out for the same reason. */
    design: jsonb()
      .$type<FormDesign>()
      .notNull()
      .default(
        sql`'{"width":640,"fieldSize":"medium","spacing":"normal","radius":4,"font":"sans","fontSize":14,"labels":"top","button":"left","border":true,"background":"#FFFFFF","text":"#333333","fieldBackground":"#FFFFFF","fieldBorder":"#EBEBEB"}'::jsonb`,
      ),
    /** DEFAULT_THANKS, written out for the same reason. */
    thanks: jsonb()
      .$type<FormThanks>()
      .notNull()
      .default(
        sql`'{"responseTime":{"de":"","en":""},"showSummary":false,"redirectUrl":""}'::jsonb`,
      ),
    /** Code of a custom form; null for a standard form. Can be 1 MB: select it only on purpose. */
    customCode: text(),
    /** Texts of the customer's email. Not part of the public config. DEFAULT_MAIL. */
    mail: jsonb()
      .$type<FormMail>()
      .notNull()
      .default(sql`'{"subject":{"de":"","en":""},"text":{"de":"","en":""}}'::jsonb`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.tenantId, t.name)],
);

export const leads = pgTable(
  'leads',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** No action on delete: a form that received requests cannot be deleted. */
    formId: uuid().references(() => forms.id),
    locationId: uuid().references(() => locations.id, { onDelete: 'set null' }),
    name: text().notNull(),
    /** Lower-cased. */
    email: text().notNull(),
    /** E.164, e.g. +4940123456. */
    phone: text().notNull(),
    preferredDate: date({ mode: 'string' }),
    timeWindow: text().$type<TimeWindow>(),
    /** Exact local time instead of a time of day, as "15:00". A wish, not a booking. */
    preferredTime: text(),
    interest: text(),
    /** What the form called the interest, if not by its standard label. */
    interestLabel: text(),
    /** Answers to own questions as asked; personal data like name and email. */
    answers: jsonb().$type<LeadAnswer[]>().notNull().default([]),
    locale: text().$type<Locale>().notNull().default('de'),
    utmSource: text(),
    utmMedium: text(),
    utmCampaign: text(),
    utmContent: text(),
    utmTerm: text(),
    gclid: text(),
    fbclid: text(),
    referrer: text(),
    landingPage: text(),
    channel: text().notNull(),
    channelType: text().$type<ChannelType>().notNull(),
    status: text().$type<LeadStatus>().notNull().default('new'),
    /** Who recorded it: the customer in the widget, or staff (phone, walk-in). */
    source: text().$type<'widget' | 'staff'>().notNull().default('widget'),
    /**
     * Earlier lead of the same customer (same email or phone within the
     * duplicate window). Duplicates are kept but not counted as new requests.
     */
    duplicateOfLeadId: uuid().references((): AnyPgColumn => leads.id, { onDelete: 'set null' }),
    /** Set once the first notifications were created (see jobs/lead-dispatch). */
    dispatchedAt: timestamp({ withTimezone: true }),
    /** When the escalation is due, in the branch's active hours. */
    escalationDueAt: timestamp({ withTimezone: true }),
    escalatedAt: timestamp({ withTimezone: true }),
    /** First acknowledgement by a branch contact, backup or owner. */
    acknowledgedAt: timestamp({ withTimezone: true }),
    acknowledgedByUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    /** Personal data removed on request (DSGVO); the row stays for statistics. */
    anonymizedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.tenantId, t.createdAt),
    index().on(t.tenantId, t.email, t.createdAt),
    index().on(t.tenantId, t.phone, t.createdAt),
    index().on(t.tenantId, t.locationId, t.createdAt),
    check(
      'leads_status',
      sql`${t.status} in ('new', 'contacted', 'appointment', 'visited', 'sale', 'cancelled')`,
    ),
    check('leads_channel_type', sql`${t.channelType} in ('paid', 'organic', 'direct')`),
    check('leads_source', sql`${t.source} in ('widget', 'staff')`),
    check(
      'leads_time_window',
      sql`${t.timeWindow} is null or ${t.timeWindow} in ('morning', 'midday', 'afternoon', 'evening')`,
    ),
    check('leads_email_lowercase', sql`${t.email} = lower(${t.email})`),
  ],
);

/** Receives every new request of a form. The signing secret is derived, see webhooks/sign.ts. */
/** Members who get a copy of the form's requests, if they may see them (notify/recipients.ts). */
export const formRecipients = pgTable(
  'form_recipients',
  {
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    formId: uuid()
      .notNull()
      .references(() => forms.id, { onDelete: 'cascade' }),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.formId, t.membershipId] }), index().on(t.membershipId)],
);

export const webhooks = pgTable(
  'webhooks',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    formId: uuid()
      .notNull()
      .references(() => forms.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    /** May contain a secret path or query: never logged. */
    url: text().notNull(),
    active: boolean().notNull().default(true),
    /** Raised to get a new signing secret. */
    secretVersion: integer().notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.tenantId, t.formId)],
);

/** One row per webhook and request. The sent content is not stored. */
export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    webhookId: uuid()
      .notNull()
      .references(() => webhooks.id, { onDelete: 'cascade' }),
    /** Null for a test with fictional data. */
    leadId: uuid().references(() => leads.id, { onDelete: 'cascade' }),
    status: text().$type<WebhookDeliveryStatus>().notNull().default('queued'),
    attempts: integer().notNull().default(0),
    /** Not sent before this time; moved ahead while an attempt is running. */
    nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** HTTP status of the last answer. */
    responseStatus: integer(),
    /** Short code of the last failure, e.g. "timeout" or "http_500". */
    lastError: text(),
    createdAt: createdAt(),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index().on(t.webhookId, t.createdAt),
    index().on(t.leadId),
    index('webhook_deliveries_due_index')
      .on(t.nextAttemptAt)
      .where(sql`${t.status} = 'queued'`),
    check(
      'webhook_deliveries_status',
      sql`${t.status} in ('queued', 'sent', 'failed', 'cancelled')`,
    ),
  ],
);

/** One row per consent kind and lead, granted or not (DSGVO proof). */
export const leadConsents = pgTable(
  'lead_consents',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    leadId: uuid()
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    kind: text().$type<ConsentKind>().notNull(),
    granted: boolean().notNull(),
    consentTextId: uuid()
      .notNull()
      .references(() => consentTexts.id, { onDelete: 'restrict' }),
    /** The text exactly as shown, with the tenant name filled in. */
    text: text().notNull(),
    /** Privacy policy linked next to the consent, if any. */
    documentUrl: text(),
    source: text().notNull(),
    /** Truncated like audit log IPs. */
    ip: text(),
    userAgent: text(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex().on(t.leadId, t.kind),
    index().on(t.tenantId),
    check('lead_consents_kind', sql`${t.kind} in ('privacy', 'marketing', 'sms')`),
  ],
);

export const leadEvents = pgTable(
  'lead_events',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    leadId: uuid()
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    type: text().notNull(),
    data: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    actorUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.leadId, t.createdAt), index().on(t.tenantId)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    leadId: uuid()
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    kind: text().$type<NotificationKind>().notNull(),
    /** Appointment the customer is told about (appointment_* kinds). */
    appointmentId: uuid().references((): AnyPgColumn => appointments.id, { onDelete: 'cascade' }),
    channel: text().$type<NotificationChannel>().notNull(),
    /** Staff recipient; null for the customer confirmation. */
    recipientUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    /** Email address or E.164 number the message goes to. */
    recipientAddress: text().notNull(),
    status: text().$type<NotificationStatus>().notNull().default('queued'),
    /** Not sent before this time (quiet hours for SMS). */
    scheduledFor: timestamp({ withTimezone: true }).notNull().defaultNow(),
    attempts: integer().notNull().default(0),
    lastError: text(),
    providerMessageId: text(),
    sentAt: timestamp({ withTimezone: true }),
    /**
     * SHA-256 of the token in the message: acknowledge link for staff, appointment link for
     * the customer. A new token per send attempt.
     */
    ackTokenHash: text().unique(),
    ackTokenExpiresAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.leadId, t.createdAt),
    index().on(t.tenantId, t.createdAt),
    check(
      'notifications_kind',
      sql`${t.kind} in ('new_lead', 'new_lead_copy', 'escalation', 'customer_confirmation', 'appointment_scheduled', 'appointment_updated', 'appointment_cancelled', 'appointment_reminder', 'customer_cancelled', 'customer_reschedule')`,
    ),
    check('notifications_channel', sql`${t.channel} in ('email', 'sms')`),
    check('notifications_status', sql`${t.status} in ('queued', 'sent', 'failed', 'cancelled')`),
  ],
);

/** A reminder to get back to the customer of a request; at most one is open per request. */
export const followUps = pgTable(
  'follow_ups',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    leadId: uuid()
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    dueOn: date().notNull(),
    /** Local time of the branch, HH:mm. */
    dueTime: text(),
    note: text(),
    /** Null: the person left or may no longer see the request. */
    assigneeUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    status: text().$type<FollowUpStatus>().notNull().default('open'),
    closedAt: timestamp({ withTimezone: true }),
    createdByUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('follow_ups_one_open')
      .on(t.leadId)
      .where(sql`${t.status} = 'open'`),
    index('follow_ups_due')
      .on(t.tenantId, t.assigneeUserId, t.dueOn)
      .where(sql`${t.status} = 'open'`),
    index().on(t.leadId),
    check('follow_ups_status', sql`${t.status} in ('open', 'done', 'cancelled')`),
  ],
);

export const appointments = pgTable(
  'appointments',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    leadId: uuid()
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    locationId: uuid()
      .notNull()
      .references(() => locations.id, { onDelete: 'restrict' }),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    status: text().$type<AppointmentStatus>().notNull().default('scheduled'),
    note: text(),
    /** Reminders that fall due after this moment are still to be sent. */
    remindersFrom: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** The customer asked for another time; the appointment stands until it is moved. */
    rescheduleRequestedAt: timestamp({ withTimezone: true }),
    rescheduleDay: date({ mode: 'string' }),
    rescheduleWindow: text().$type<TimeWindow>(),
    rescheduleMessage: text(),
    /** Incremented on every change the customer is told about (iCalendar SEQUENCE). */
    sequence: integer().notNull().default(0),
    createdByUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.tenantId, t.locationId, t.startsAt),
    index().on(t.leadId),
    check(
      'appointments_status',
      sql`${t.status} in ('scheduled', 'completed', 'no_show', 'cancelled')`,
    ),
    check('appointments_time', sql`${t.endsAt} > ${t.startsAt}`),
  ],
);

// --- Sales ------------------------------------------------------------------

/** What an import changed on a sale; `before` is null for a new one. Never an order number. */
export interface SaleChange {
  saleId: string;
  before: SaleValues | null;
  /** The import that wrote the values in `before`. */
  importId: string | null;
}

export interface SaleValues {
  amountCents: number;
  soldOn: string;
  cancelled: boolean;
  leadId: string | null;
  matchStatus: SaleMatchStatus;
  matchedBy: SaleMatchedBy | null;
  candidateLeadIds: string[];
}

export interface SaleImportCounts {
  total: number;
  created: number;
  updated: number;
  matched: number;
  unmatched: number;
  review: number;
  cancelled: number;
}

export const saleImports = pgTable(
  'sale_imports',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Counts up: imports of one tenant never run at the same time. */
    number: bigint({ mode: 'number' }).generatedAlwaysAsIdentity(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    createdByUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    fileName: text(),
    /** Uploaded by a user, or sent to the incoming webhook. */
    source: text().$type<'csv' | 'webhook'>().notNull().default('csv'),
    counts: jsonb().$type<SaleImportCounts>().notNull(),
    changes: jsonb().$type<SaleChange[]>().notNull().default([]),
    undoneAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.tenantId, t.number)],
);

/** Orders of the store. Contact data of the buyer is used for matching and never stored. */
export const sales = pgTable(
  'sales',
  {
    id: uuid().primaryKey().defaultRandom(),
    tenantId: uuid()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** The order number, or its salted hash once the customer was erased. */
    orderRef: text().notNull(),
    erased: boolean().notNull().default(false),
    /** Net, in euro cents. */
    amountCents: integer().notNull(),
    soldOn: date({ mode: 'string' }).notNull(),
    cancelled: boolean().notNull().default(false),
    leadId: uuid(),
    matchStatus: text().$type<SaleMatchStatus>().notNull(),
    matchedBy: text().$type<SaleMatchedBy>(),
    /** The requests a user chooses from while the sale is in review. */
    candidateLeadIds: uuid()
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** The import that wrote the current values. */
    importId: uuid().references(() => saleImports.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex().on(t.tenantId, t.orderRef),
    index().on(t.tenantId, t.leadId),
    index().on(t.importId),
    check('sales_match_status', sql`${t.matchStatus} in ('matched', 'unmatched', 'review')`),
    check('sales_matched_lead', sql`(${t.matchStatus} = 'matched') = (${t.leadId} is not null)`),
    check(
      'sales_matched_by',
      sql`${t.matchedBy} is null or ${t.matchedBy} in ('email', 'phone', 'both', 'user')`,
    ),
    check('sales_amount', sql`${t.amountCents} >= 0`),
  ],
);

/** One row per tenant; locking it lets only one import run at a time. */
export const salesKeys = pgTable('sales_keys', {
  tenantId: uuid()
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  /** Random; makes the hashes of erased order numbers useless without the database. */
  salt: text().notNull(),
  /** Hash of the incoming webhook's key; null until one is created. */
  keyHash: text().unique(),
  keyCreatedAt: timestamp({ withTimezone: true }),
});
