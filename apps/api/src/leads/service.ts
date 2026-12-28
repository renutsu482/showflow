import {
  canSeeFollowUps,
  CUSTOMER_NOTIFICATION_KINDS,
  LEAD_STATUS_RANK,
  type LeadStatus,
} from '@showflow/shared';
import { and, asc, desc, eq, inArray, isNull, type SQL, sql } from 'drizzle-orm';

import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import type { Transaction } from '../db/client.js';
import {
  appointments,
  followUps,
  leadConsents,
  leadEvents,
  leads,
  locations,
  notifications,
  sales,
  users,
} from '../db/schema.js';
import { forbidden, notFound } from '../lib/errors.js';
import type { TenantContext } from '../types.js';
import { assigneeActive } from './follow-ups.js';

/**
 * Location scope in the API layer. Row level security enforces the same rule
 * (policy location_scope); this keeps queries correct even for the owner role.
 */
export function locationScope(
  ctx: TenantContext,
  column: AnyPgColumn = leads.locationId,
): SQL | undefined {
  if (ctx.locationIds === null) return undefined;
  if (ctx.locationIds.length === 0) return sql`false`;
  return inArray(column, ctx.locationIds);
}

export function canUseLocation(ctx: TenantContext, locationId: string): boolean {
  return ctx.locationIds === null || ctx.locationIds.includes(locationId);
}

export function assertLocation(ctx: TenantContext, locationId: string): void {
  if (!canUseLocation(ctx, locationId)) throw forbidden('Location outside your scope');
}

// --- Masking for roles without access to personal data -----------------------------------

export function maskName(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => `${part[0]}.`)
    .join(' ');
}

export function maskEmail(email: string): string {
  // Requests entered by staff may have none: "not set", not hidden.
  if (!email) return '';
  const [local = '', domain = ''] = email.split('@');
  return local && domain ? `${local[0]}•••@${domain}` : '•••';
}

export function maskPhone(phone: string): string {
  if (!phone) return '';
  return phone.length > 4 ? `•••${phone.slice(-2)}` : '•••';
}

export interface Person {
  name: string;
  email: string;
  phone: string;
}

export function personFor<T extends Person>(ctx: TenantContext, row: T): T {
  if (ctx.role.piiAccess) return row;
  return {
    ...row,
    name: maskName(row.name),
    email: maskEmail(row.email),
    phone: maskPhone(row.phone),
  };
}

// --- Loading -------------------------------------------------------------------------------

/** A visible, not anonymized lead of the tenant, locked for update when asked. */
export async function findLead(
  tx: Transaction,
  ctx: TenantContext,
  id: string,
  options: { lock?: boolean } = {},
) {
  const query = tx
    .select()
    .from(leads)
    .where(
      and(
        eq(leads.tenantId, ctx.tenantId),
        eq(leads.id, id),
        isNull(leads.anonymizedAt),
        locationScope(ctx),
      ),
    )
    .limit(1);
  const [lead] = options.lock ? await query.for('update') : await query;
  if (!lead) throw notFound();
  return lead;
}

export async function findLocation(tx: Transaction, ctx: TenantContext, id: string) {
  const [location] = await tx
    .select()
    .from(locations)
    .where(and(eq(locations.tenantId, ctx.tenantId), eq(locations.id, id)))
    .limit(1);
  if (!location) throw notFound('Location not found');
  return location;
}

/** Everything the record drawer shows: lead, consents and a merged timeline. */
/** What the customer asked for with the link in the email. */
export const rescheduleWish = {
  rescheduleRequestedAt: appointments.rescheduleRequestedAt,
  rescheduleDay: appointments.rescheduleDay,
  rescheduleWindow: appointments.rescheduleWindow,
  rescheduleMessage: appointments.rescheduleMessage,
};

/** The customer's message is personal data. */
export const withoutMessage = <T extends { rescheduleMessage: string | null }>(
  ctx: TenantContext,
  row: T,
): T => (ctx.role.piiAccess ? row : { ...row, rescheduleMessage: null });

export async function leadDetail(tx: Transaction, ctx: TenantContext, id: string) {
  const lead = await findLead(tx, ctx, id);
  const [location] = lead.locationId
    ? await tx
        .select({ id: locations.id, name: locations.name, timezone: locations.timezone })
        .from(locations)
        .where(eq(locations.id, lead.locationId))
        .limit(1)
    : [];
  const [acknowledgedBy] = lead.acknowledgedByUserId
    ? await tx
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, lead.acknowledgedByUserId))
        .limit(1)
    : [];
  const [duplicateOf] = lead.duplicateOfLeadId
    ? await tx
        .select({ id: leads.id, createdAt: leads.createdAt })
        .from(leads)
        .where(
          and(eq(leads.id, lead.duplicateOfLeadId), isNull(leads.anonymizedAt), locationScope(ctx)),
        )
        .limit(1)
    : [];
  const [repeats] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(leads)
    .where(and(eq(leads.tenantId, ctx.tenantId), eq(leads.duplicateOfLeadId, lead.id)));

  const consents = await tx
    .select({
      kind: leadConsents.kind,
      granted: leadConsents.granted,
      text: leadConsents.text,
      documentUrl: leadConsents.documentUrl,
      source: leadConsents.source,
      createdAt: leadConsents.createdAt,
    })
    .from(leadConsents)
    .where(eq(leadConsents.leadId, lead.id))
    .orderBy(asc(leadConsents.kind));

  const events = await tx
    .select({
      id: leadEvents.id,
      type: leadEvents.type,
      data: leadEvents.data,
      actorName: users.name,
      createdAt: leadEvents.createdAt,
    })
    .from(leadEvents)
    .leftJoin(users, eq(users.id, leadEvents.actorUserId))
    .where(eq(leadEvents.leadId, lead.id))
    .orderBy(desc(leadEvents.createdAt));

  const sent = await tx
    .select({
      id: notifications.id,
      kind: notifications.kind,
      channel: notifications.channel,
      status: notifications.status,
      recipientName: users.name,
      scheduledFor: notifications.scheduledFor,
      sentAt: notifications.sentAt,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .leftJoin(users, eq(users.id, notifications.recipientUserId))
    .where(eq(notifications.leadId, lead.id))
    .orderBy(desc(notifications.createdAt));

  const leadAppointments = await tx
    .select({
      id: appointments.id,
      locationId: appointments.locationId,
      locationName: locations.name,
      timezone: locations.timezone,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      status: appointments.status,
      note: appointments.note,
      ...rescheduleWish,
    })
    .from(appointments)
    .innerJoin(locations, eq(locations.id, appointments.locationId))
    .where(eq(appointments.leadId, lead.id))
    .orderBy(desc(appointments.startsAt));

  const planned = canSeeFollowUps(ctx.role)
    ? await tx
        .select({
          id: followUps.id,
          dueOn: followUps.dueOn,
          dueTime: followUps.dueTime,
          note: followUps.note,
          status: followUps.status,
          assigneeUserId: followUps.assigneeUserId,
          assigneeName: users.name,
          active: assigneeActive,
        })
        .from(followUps)
        .innerJoin(leads, eq(leads.id, followUps.leadId))
        .leftJoin(users, eq(users.id, followUps.assigneeUserId))
        .where(eq(followUps.leadId, lead.id))
        .orderBy(desc(followUps.createdAt))
    : [];

  const bought = await tx
    .select({
      id: sales.id,
      orderNo: sales.orderRef,
      erased: sales.erased,
      amountCents: sales.amountCents,
      soldOn: sales.soldOn,
      cancelled: sales.cancelled,
    })
    .from(sales)
    .where(and(eq(sales.tenantId, ctx.tenantId), eq(sales.leadId, lead.id)))
    .orderBy(desc(sales.soldOn), asc(sales.id));

  // Notes may hold personal data too.
  const visibleEvents = ctx.role.piiAccess
    ? events
    : events.map((e) => (e.type === 'note' ? { ...e, data: { hidden: true } } : e));

  return {
    lead: {
      ...personFor(ctx, {
        id: lead.id,
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
      }),
      status: lead.status,
      locationId: lead.locationId,
      locationName: location?.name ?? null,
      timezone: location?.timezone ?? 'Europe/Berlin',
      preferredDate: lead.preferredDate,
      timeWindow: lead.timeWindow,
      preferredTime: lead.preferredTime,
      interest: lead.interest,
      interestLabel: lead.interestLabel,
      // The questions may stay visible; what the customer wrote is personal data.
      answers: ctx.role.piiAccess
        ? lead.answers
        : lead.answers.map((answer) => ({ ...answer, value: null })),
      locale: lead.locale,
      channel: lead.channel,
      channelType: lead.channelType,
      utmSource: lead.utmSource,
      utmMedium: lead.utmMedium,
      utmCampaign: lead.utmCampaign,
      utmContent: lead.utmContent,
      utmTerm: lead.utmTerm,
      gclid: lead.gclid,
      fbclid: lead.fbclid,
      referrer: lead.referrer,
      landingPage: lead.landingPage,
      duplicateOf: duplicateOf ?? null,
      repeatCount: repeats?.count ?? 0,
      acknowledgedAt: lead.acknowledgedAt,
      acknowledgedBy: acknowledgedBy?.name ?? null,
      escalatedAt: lead.escalatedAt,
      createdAt: lead.createdAt,
    },
    consents,
    events: visibleEvents,
    notifications: sent.map((n) => ({
      ...n,
      // The customer is not a user; show who got the message, not the address.
      recipient: CUSTOMER_NOTIFICATION_KINDS.includes(n.kind) ? 'customer' : 'staff',
    })),
    appointments: leadAppointments.map((a) => withoutMessage(ctx, a)),
    followUps: planned.map(({ active, ...f }) => ({
      ...f,
      ...(f.status === 'open' && !active ? { assigneeUserId: null, assigneeName: null } : {}),
      note: ctx.role.piiAccess ? f.note : null,
    })),
    // Amounts are business numbers; an order number leads to the customer.
    sales: bought.map(({ erased, orderNo, ...sale }) => ({
      ...sale,
      orderNo: ctx.role.piiAccess && !erased ? orderNo : null,
    })),
  };
}

/** Moves a lead forward in the funnel, never back and never out of cancelled. */
export function advancedStatus(current: LeadStatus, target: LeadStatus): LeadStatus | null {
  if (current === 'cancelled' || target === 'cancelled') return null;
  return LEAD_STATUS_RANK[target] > LEAD_STATUS_RANK[current] ? target : null;
}

/** Street and town in one line, for emails and the customer page. */
export function branchAddress(
  location: { street: string; postalCode: string; city: string } | null,
) {
  if (!location) return null;
  const line = [location.street, [location.postalCode, location.city].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ');
  return line || null;
}
