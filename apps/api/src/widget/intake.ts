import {
  classifyChannel,
  CONSENT_KINDS,
  MAX_PREFERRED_DATE_DAYS,
  wishTimes,
  type LeadIntakeBody,
} from '@showflow/shared';
import { and, asc, eq, gte, isNull, or } from 'drizzle-orm';
import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

import { withContext, type Database, type Transaction } from '../db/client.js';
import {
  leadConsents,
  leadEvents,
  leads,
  locations,
  webhookDeliveries,
  webhooks,
} from '../db/schema.js';
import { badRequest } from '../lib/errors.js';
import { readAnswers, shownFields } from './answers.js';
import { addDays, isCalendarDate, todayIn } from './dates.js';
import { consentTextsByIds, renderConsent, type WidgetForm } from './forms.js';

const invalid = (path: string, message: string) =>
  badRequest('validation_error', 'Invalid request', [{ path, message }]);

/** E.164 number, or null if it is not a valid number for the country. */
export function toE164(input: string, country: string): string | null {
  const parsed = parsePhoneNumberFromString(input, country as CountryCode);
  return parsed?.isValid() ? parsed.number : null;
}

/**
 * The earliest original request with the same email or phone number since `since`. An empty
 * value matches nothing: customers without an email are not all the same one.
 */
export async function findOriginalLead(
  tx: Transaction,
  tenantId: string,
  contact: { email: string; phone: string },
  since: Date,
): Promise<string | null> {
  const same = [
    contact.email ? eq(leads.email, contact.email) : undefined,
    contact.phone ? eq(leads.phone, contact.phone) : undefined,
  ].filter((c) => c !== undefined);
  if (same.length === 0) return null;
  const [original] = await tx
    .select({ id: leads.id })
    .from(leads)
    .where(
      and(
        eq(leads.tenantId, tenantId),
        isNull(leads.duplicateOfLeadId),
        gte(leads.createdAt, since),
        or(...same),
      ),
    )
    .orderBy(asc(leads.createdAt))
    .limit(1);
  return original?.id ?? null;
}

export interface IntakeMeta {
  ip: string | null;
  userAgent: string | null;
  duplicateWindowDays: number;
  now?: Date;
}

export interface IntakeResult {
  leadId: string;
  duplicateOfLeadId: string | null;
  /** Webhook deliveries to queue, one per active webhook of the form. */
  deliveryIds: string[];
}

/**
 * Stores a widget request as a lead with its consents, first events and webhook
 * deliveries, in the form's tenant. Field rules follow the form's field list; values of fields it
 * no longer has are refused, so the widget offers to load the changed form.
 */
export async function createLeadFromWidget(
  db: Database,
  form: WidgetForm,
  body: LeadIntakeBody,
  meta: IntakeMeta,
): Promise<IntakeResult> {
  const now = meta.now ?? new Date();
  const dateField = form.fields.find((f) => f.type === 'preferredDate');
  const interestField = form.fields.find((f) => f.type === 'interest');

  if (!dateField && (body.preferredDate || body.timeWindow || body.preferredTime)) {
    throw invalid('fields.preferredDate', 'Unknown field');
  }
  if (!interestField && body.interest) throw invalid('fields.interest', 'Unknown field');
  // What the visitor did not see is neither required nor stored.
  const shown = shownFields(form.fields, body.answers, body.interest);
  const showsDate = shown.has('preferredDate');
  const showsInterest = shown.has('interest');
  const preferredDate = showsDate ? body.preferredDate : null;
  const preferredTime = showsDate ? body.preferredTime : null;
  const timeWindow = showsDate && !preferredTime ? body.timeWindow : null;
  const interest = showsInterest ? body.interest : null;
  if (showsDate && dateField?.required && !preferredDate)
    throw invalid('preferredDate', 'Required');
  if (showsInterest && interestField?.required && !interest) throw invalid('interest', 'Required');
  if (interest && !interestField?.options.some((o) => o.de === interest)) {
    throw invalid('interest', 'Unknown option');
  }
  const own = readAnswers(form.fields, body.answers, body.hidden, shown);
  if (!own.ok) throw badRequest('validation_error', 'Invalid request', own.issues);

  return withContext(db, { tenantId: form.tenantId }, async (tx) => {
    const [location] = await tx
      .select({
        id: locations.id,
        country: locations.country,
        timezone: locations.timezone,
        wishDays: locations.wishDays,
        wishTimes: locations.wishTimes,
      })
      .from(locations)
      .where(and(eq(locations.tenantId, form.tenantId), eq(locations.id, body.locationId)))
      .limit(1);
    if (!location) throw invalid('locationId', 'Unknown location');

    if (preferredDate) {
      const today = todayIn(location.timezone, now);
      if (
        !isCalendarDate(preferredDate) ||
        // Nobody could confirm an exact time today in time.
        (preferredTime ? preferredDate <= today : preferredDate < today) ||
        preferredDate > addDays(today, MAX_PREFERRED_DATE_DAYS)
      ) {
        throw invalid('preferredDate', 'Date out of range');
      }
    }

    if (
      preferredTime &&
      !(preferredDate && wishTimes(location, preferredDate).includes(preferredTime))
    ) {
      throw invalid('preferredTime', 'Time not offered');
    }

    const phone = toE164(body.phone, location.country);
    if (!phone) throw invalid('phone', 'Invalid phone number');

    const texts = await consentTextsByIds(tx, body.consentTextIds);
    for (const kind of CONSENT_KINDS) {
      // Without a text the customer was not asked; nothing is stored about it.
      const notAsked = !body.consentTextIds[kind] && !body.consents[kind];
      if (!texts[kind] && !notAsked) {
        throw invalid(`consentTextIds.${kind}`, 'Unknown consent text');
      }
    }

    // The earliest original request of this customer within the window.
    const since = new Date(now.getTime() - meta.duplicateWindowDays * 86_400_000);
    const originalId = await findOriginalLead(
      tx,
      form.tenantId,
      { email: body.email, phone },
      since,
    );

    const { channel, channelType } = classifyChannel(body.attribution);

    const [lead] = await tx
      .insert(leads)
      .values({
        tenantId: form.tenantId,
        formId: form.id,
        locationId: location.id,
        name: body.name,
        email: body.email,
        phone,
        preferredDate,
        timeWindow,
        preferredTime,
        interest,
        interestLabel: interest ? interestField?.label.de.trim() || null : null,
        answers: own.answers,
        locale: body.locale,
        ...body.attribution,
        channel,
        channelType,
        duplicateOfLeadId: originalId,
      })
      .returning({ id: leads.id });
    if (!lead) throw new Error('Failed to create lead');

    await tx.insert(leadConsents).values(
      CONSENT_KINDS.filter((kind) => texts[kind]).map((kind) => ({
        tenantId: form.tenantId,
        leadId: lead.id,
        kind,
        granted: body.consents[kind],
        consentTextId: texts[kind]!.id,
        text: renderConsent(texts[kind]!.body, form.tenantName),
        documentUrl: kind === 'privacy' ? form.privacyPolicyUrl : null,
        source: 'widget',
        ip: meta.ip,
        userAgent: meta.userAgent,
      })),
    );

    await tx.insert(leadEvents).values([
      {
        tenantId: form.tenantId,
        leadId: lead.id,
        type: 'created',
        data: { source: 'widget', formId: form.id },
      },
      ...(originalId
        ? [
            {
              tenantId: form.tenantId,
              leadId: lead.id,
              type: 'duplicate_detected',
              data: { duplicateOfLeadId: originalId },
            },
          ]
        : []),
    ]);

    // Locked, so that a webhook deleted at this moment cannot make the request fail.
    const targets = await tx
      .select({ id: webhooks.id })
      .from(webhooks)
      .where(
        and(
          eq(webhooks.tenantId, form.tenantId),
          eq(webhooks.formId, form.id),
          eq(webhooks.active, true),
        ),
      )
      .for('key share');
    const deliveries =
      targets.length > 0
        ? await tx
            .insert(webhookDeliveries)
            .values(
              targets.map((w) => ({ tenantId: form.tenantId, webhookId: w.id, leadId: lead.id })),
            )
            .returning({ id: webhookDeliveries.id })
        : [];

    return {
      leadId: lead.id,
      duplicateOfLeadId: originalId,
      deliveryIds: deliveries.map((d) => d.id),
    };
  });
}
