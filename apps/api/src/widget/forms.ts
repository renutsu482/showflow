import type {
  ConsentKind,
  FormDesign,
  FormField,
  FormTexts,
  FormThanks,
  Locale,
} from '@showflow/shared';
import { CONSENT_KINDS, MAX_PREFERRED_DATE_DAYS, TIME_WINDOWS } from '@showflow/shared';
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';

import type { Database, Executor } from '../db/client.js';
import { consentTexts, forms, locations } from '../db/schema.js';
import { addDays, todayIn } from './dates.js';

export interface WidgetForm {
  id: string;
  tenantId: string;
  tenantName: string;
  active: boolean;
  allowedOrigins: string[];
  privacyPolicyUrl: string;
  fields: FormField[];
  texts: FormTexts;
  accentColor: string;
  design: FormDesign;
  thanks: FormThanks;
  /** Drawn by its own code, see formCode. */
  custom: boolean;
}

/** Looks up a form by its public key, across tenants (security definer function). */
export async function findWidgetForm(db: Database, publicKey: string): Promise<WidgetForm | null> {
  if (publicKey.length > 100) return null;
  const result = await db.execute<{
    id: string;
    tenant_id: string;
    tenant_name: string;
    active: boolean;
    allowed_origins: string[];
    privacy_policy_url: string;
    fields: FormField[];
    texts: FormTexts;
    accent_color: string;
    design: FormDesign;
    thanks: FormThanks;
    custom: boolean;
  }>(sql`select * from find_widget_form(${publicKey})`);
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    tenantId: row.tenant_id,
    tenantName: row.tenant_name,
    active: row.active,
    allowedOrigins: row.allowed_origins,
    privacyPolicyUrl: row.privacy_policy_url,
    fields: row.fields,
    texts: row.texts,
    accentColor: row.accent_color,
    design: row.design,
    thanks: row.thanks,
    custom: row.custom,
  };
}

export interface ConsentText {
  id: string;
  kind: ConsentKind;
  body: string;
}

export const renderConsent = (body: string, company: string) =>
  body.replaceAll('{company}', company);

/** The newest version of each consent text in a language. */
export async function currentConsentTexts(
  tx: Executor,
  locale: Locale,
): Promise<Record<ConsentKind, ConsentText>> {
  const rows = await tx
    .selectDistinctOn([consentTexts.kind], {
      id: consentTexts.id,
      kind: consentTexts.kind,
      body: consentTexts.body,
    })
    .from(consentTexts)
    .where(eq(consentTexts.locale, locale))
    .orderBy(consentTexts.kind, desc(consentTexts.version));
  const byKind = Object.fromEntries(rows.map((row) => [row.kind, row]));
  for (const kind of CONSENT_KINDS) {
    if (!byKind[kind]) throw new Error(`Missing consent text ${kind}/${locale}`);
  }
  return byKind as Record<ConsentKind, ConsentText>;
}

/** Days a customer can wish for, from today in the zone of the branch. */
function dateRange(timeZone: string) {
  const min = todayIn(timeZone);
  return { min, max: addDays(min, MAX_PREFERRED_DATE_DAYS) };
}

/** What a form shows besides its own settings. */
export async function formSurroundings(
  tx: Executor,
  tenant: { id: string; name: string },
  locale: Locale,
  /** Address, phone, photo and wish times, which only custom forms can show. */
  details = false,
) {
  const branches = await tx
    .select({
      id: locations.id,
      name: locations.name,
      city: locations.city,
      country: locations.country,
      timezone: locations.timezone,
      ...(details && {
        street: locations.street,
        postalCode: locations.postalCode,
        phone: locations.phone,
        photoUrl: locations.photoUrl,
        wishDays: locations.wishDays,
        wishTimes: locations.wishTimes,
      }),
    })
    .from(locations)
    .where(eq(locations.tenantId, tenant.id))
    .orderBy(asc(locations.name));
  const consents = await currentConsentTexts(tx, locale);
  return {
    locale,
    company: tenant.name,
    locations: branches.map((b) => ({ ...b, dateRange: dateRange(b.timezone) })),
    timeWindows: TIME_WINDOWS,
    // For scripts that are still cached, and until a branch is chosen.
    dateRange: dateRange('Europe/Berlin'),
    consents: Object.fromEntries(
      CONSENT_KINDS.map((kind) => [
        kind,
        { id: consents[kind].id, text: renderConsent(consents[kind].body, tenant.name) },
      ]),
    ),
  };
}

/** The code of a custom form. */
export async function formCode(tx: Executor, formId: string): Promise<string> {
  const [form] = await tx
    .select({ code: forms.customCode })
    .from(forms)
    .where(eq(forms.id, formId))
    .limit(1);
  return form?.code ?? '';
}

/** Origins of the branch photos, for the Content Security Policy. */
export async function photoOrigins(tx: Executor, tenantId: string): Promise<string[]> {
  const rows = await tx
    .select({ url: locations.photoUrl })
    .from(locations)
    .where(eq(locations.tenantId, tenantId));
  const origins = rows.filter((r) => r.url).map((r) => new URL(r.url).origin);
  // A valid address may contain ";" or ",", which would start something new in the header.
  return [...new Set(origins)].filter((o) => /^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(o)).sort();
}

/** Consent texts by id; only ids whose kind matches are returned. */
export async function consentTextsByIds(
  tx: Executor,
  ids: Partial<Record<ConsentKind, string>>,
): Promise<Partial<Record<ConsentKind, ConsentText>>> {
  const rows = await tx
    .select({ id: consentTexts.id, kind: consentTexts.kind, body: consentTexts.body })
    .from(consentTexts)
    .where(
      inArray(
        consentTexts.id,
        Object.values(ids).filter((id) => id !== undefined),
      ),
    );
  const result: Partial<Record<ConsentKind, ConsentText>> = {};
  for (const kind of CONSENT_KINDS) {
    const row = rows.find((r) => r.id === ids[kind] && r.kind === kind);
    if (row) result[kind] = row;
  }
  return result;
}
