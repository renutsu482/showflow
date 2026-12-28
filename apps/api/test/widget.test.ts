import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  DEFAULT_DESIGN,
  DEFAULT_THANKS,
  DEFAULT_FORM_FIELDS,
  EMPTY_FORM_TEXTS,
  formFieldListSchema,
  leadIntakeBodySchema,
  type ConsentKind,
  type FormField,
} from '@showflow/shared';
import { asc, eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { expect, it } from 'vitest';

import { withContext } from '../src/db/client.js';
import {
  auditLogs,
  consentTexts,
  forms,
  leadConsents,
  leadEvents,
  leads,
  locations,
  webhooks,
} from '../src/db/schema.js';
import { MIGRATIONS_FOLDER } from '../src/db/migrate.js';
import { addDays, todayIn } from '../src/widget/dates.js';
import { findWidgetForm } from '../src/widget/forms.js';
import { createLeadFromWidget } from '../src/widget/intake.js';
import { signFormToken } from '../src/widget/token.js';
import {
  api,
  createLocation,
  createMember,
  createTenant,
  describeDb,
  login,
  useTestContext,
} from './helpers.js';

const SITE = 'https://www.kuechenstudio-weber.example';
const KEY = 'test-form-weber';

describeDb('widget and lead intake', () => {
  const ctx = useTestContext();

  async function setup(formOverrides: Partial<typeof forms.$inferInsert> = {}) {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    const hamburg = await createLocation(ctx, weber.tenant.id, 'Hamburg');
    const berlin = await createLocation(ctx, weber.tenant.id, 'Berlin');
    const [form] = await ctx.owner.db
      .insert(forms)
      .values({
        tenantId: weber.tenant.id,
        publicKey: KEY,
        name: 'Website',
        allowedOrigins: [SITE],
        privacyPolicyUrl: `${SITE}/datenschutz`,
        fields: DEFAULT_FORM_FIELDS,
        texts: EMPTY_FORM_TEXTS,
        ...formOverrides,
      })
      .returning();
    const texts = await ctx.owner.db
      .select()
      .from(consentTexts)
      .where(eq(consentTexts.locale, 'de'))
      .orderBy(asc(consentTexts.version));
    const textIds = Object.fromEntries(texts.map((t) => [t.kind, t.id])) as Record<
      ConsentKind,
      string
    >;
    return { weber, hamburg, berlin, form: form!, textIds };
  }

  const token = (ageMs = 10_000) =>
    signFormToken(ctx.env.FORM_TOKEN_SECRET, KEY, Date.now() - ageMs);

  function lead(
    s: Awaited<ReturnType<typeof setup>>,
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      token: token(),
      website: '',
      parentOrigin: SITE,
      locale: 'de',
      locationId: s.hamburg.id,
      preferredDate: null,
      timeWindow: 'afternoon',
      interest: 'Küche',
      name: 'Anna Schmidt',
      email: 'Anna.Schmidt@example.com',
      phone: '+49 30 12345678',
      consents: { privacy: true, marketing: true, sms: false },
      consentTextIds: s.textIds,
      attribution: {
        gclid: 'abc123',
        utmCampaign: 'herbst',
        landingPage: `${SITE}/kuechen`,
        referrer: 'https://www.google.de/',
      },
      ...overrides,
    };
  }

  const submit = (body: Record<string, unknown>) =>
    request(ctx.app).post(`/widget/f/${KEY}/leads`).send(body);

  const storedLeads = () =>
    ctx.owner.db.select().from(leads).orderBy(asc(leads.createdAt), asc(leads.id));

  it('serves the form page only to the allowed websites', async () => {
    await setup();
    const res = await request(ctx.app).get(`/widget/f/${KEY}?lang=en`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.headers['content-security-policy']).toContain(`frame-ancestors ${SITE}`);
    expect(res.headers['x-frame-options']).toBeUndefined();
    expect(res.text).toContain('<html lang="en">');
    expect(res.text).toMatch(/src="\.\.\/assets\/frame\.js\?v=\w+"/);

    expect((await request(ctx.app).get('/widget/f/unknown')).status).toBe(404);
  });

  it('lets only the web app frame the preview page', async () => {
    const res = await request(ctx.app).get('/widget/preview/form?lang=en');
    expect(res.status).toBe(200);
    expect(res.headers['content-security-policy']).toContain(
      `frame-ancestors ${ctx.env.ALLOWED_ORIGINS.join(' ')}`,
    );
    expect(res.headers['x-frame-options']).toBeUndefined();
    expect(res.text).toContain('<html lang="en">');
  });

  it('gives the editor what the preview shows around the fields', async () => {
    const { weber } = await setup();
    const other = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    await createLocation(ctx, other.tenant.id, 'Leipzig');
    await createMember(ctx, weber, 'miriam@weber.example', 'marketing');
    const marketing = await login(ctx, 'miriam@weber.example');
    const res = await api(ctx, marketing).get('/forms/preview-data?lang=en');
    expect(res.status).toBe(200);
    expect(res.body.company).toBe('Küchenstudio Weber');
    expect(res.body.locations.map((l: { name: string }) => l.name)).toEqual(['Berlin', 'Hamburg']);
    expect(res.body.consents.privacy.text).toContain('Küchenstudio Weber');
    expect(res.body).not.toHaveProperty('token');

    expect((await api(ctx).get('/forms/preview-data')).status).toBe(401);
    await createMember(ctx, weber, 'lars@weber.example', 'store_lead');
    const storeLead = await login(ctx, 'lars@weber.example');
    expect((await api(ctx, storeLead).get('/forms/preview-data')).status).toBe(403);
  });

  it('hides inactive forms', async () => {
    await setup({ active: false });
    expect((await request(ctx.app).get(`/widget/f/${KEY}`)).status).toBe(404);
    expect((await request(ctx.app).get(`/widget/f/${KEY}/config?origin=${SITE}`)).status).toBe(404);
  });

  it('returns the config with locations and consent texts for an allowed origin', async () => {
    const s = await setup();
    const res = await request(ctx.app).get(
      `/widget/f/${KEY}/config?origin=${encodeURIComponent(`${SITE}/`)}&lang=de`,
    );
    expect(res.status).toBe(200);
    expect(res.body.company).toBe('Küchenstudio Weber');
    expect(res.body.locations.map((l: { name: string }) => l.name)).toEqual(['Berlin', 'Hamburg']);
    expect(res.body.consents.privacy.id).toBe(s.textIds.privacy);
    expect(res.body.consents.privacy.text).toContain('Küchenstudio Weber');
    expect(res.body.consents.privacy.text).not.toContain('{company}');
    expect(res.body.token).toMatch(/^\d+\./);
    expect(res.body.design).toEqual(DEFAULT_DESIGN);
    expect(res.body.thanks).toEqual(DEFAULT_THANKS);
    expect(res.body).not.toHaveProperty('mail');
    expect(res.body.fields.at(-1)).toMatchObject({
      type: 'phone',
      width: 'half',
      placeholder: { de: '', en: '' },
    });
    expect(res.body.timeWindows).toEqual(['morning', 'midday', 'afternoon', 'evening']);

    const other = await request(ctx.app).get(
      `/widget/f/${KEY}/config?origin=${encodeURIComponent('https://evil.example')}`,
    );
    expect(other.status).toBe(403);
    expect(other.body.error.code).toBe('origin_not_allowed');
  });

  it('stores a lead with consents, channel and first event', async () => {
    const s = await setup();
    const res = await submit(lead(s));
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ status: 'received' });

    const [stored] = await storedLeads();
    expect(stored).toMatchObject({
      tenantId: s.weber.tenant.id,
      formId: s.form.id,
      locationId: s.hamburg.id,
      name: 'Anna Schmidt',
      email: 'anna.schmidt@example.com',
      phone: '+493012345678',
      timeWindow: 'afternoon',
      interest: 'Küche',
      gclid: 'abc123',
      utmCampaign: 'herbst',
      channel: 'google',
      channelType: 'paid',
      status: 'new',
      duplicateOfLeadId: null,
    });

    const consents = await ctx.owner.db
      .select()
      .from(leadConsents)
      .where(eq(leadConsents.leadId, stored!.id))
      .orderBy(asc(leadConsents.kind));
    expect(consents.map((c) => [c.kind, c.granted])).toEqual([
      ['marketing', true],
      ['privacy', true],
      ['sms', false],
    ]);
    const privacy = consents.find((c) => c.kind === 'privacy')!;
    expect(privacy.consentTextId).toBe(s.textIds.privacy);
    expect(privacy.text).toContain('Küchenstudio Weber');
    expect(privacy.documentUrl).toBe(`${SITE}/datenschutz`);
    expect(privacy.source).toBe('widget');
    expect(privacy.ip).toMatch(/\.0$|::$/);

    const events = await ctx.owner.db
      .select()
      .from(leadEvents)
      .where(eq(leadEvents.leadId, stored!.id));
    expect(events.map((e) => e.type)).toEqual(['created']);

    // Notifications are sent by the worker.
    expect(ctx.jobs.jobs).toEqual([
      {
        name: 'lead-dispatch',
        data: { tenantId: s.weber.tenant.id, leadId: stored!.id },
        options: { singletonKey: stored!.id },
      },
    ]);
  });

  it('links repeat requests to the first one by email or phone', async () => {
    const s = await setup();
    expect((await submit(lead(s))).status).toBe(201);
    expect((await submit(lead(s, { locationId: s.berlin.id }))).status).toBe(201);
    expect(
      (await submit(lead(s, { email: 'anna.privat@example.com', phone: '030 12345678' }))).status,
    ).toBe(201);
    expect(
      (await submit(lead(s, { email: 'tom@example.com', phone: '+49 40 7654321' }))).status,
    ).toBe(201);

    const [first, second, third, other] = await storedLeads();
    expect(first!.duplicateOfLeadId).toBeNull();
    expect(second!.duplicateOfLeadId).toBe(first!.id);
    // Same phone, different email: still linked to the original request.
    expect(third!.duplicateOfLeadId).toBe(first!.id);
    expect(other!.duplicateOfLeadId).toBeNull();

    const events = await ctx.owner.db
      .select()
      .from(leadEvents)
      .where(eq(leadEvents.leadId, second!.id));
    expect(events.map((e) => e.type).sort()).toEqual(['created', 'duplicate_detected']);
  });

  it('silently drops bot submissions', async () => {
    const s = await setup();
    const honeypot = await submit(lead(s, { website: 'https://spam.example' }));
    expect(honeypot.status).toBe(201);
    const tooFast = await submit(lead(s, { token: token(500) }));
    expect(tooFast.status).toBe(201);
    expect(await storedLeads()).toHaveLength(0);
    expect(ctx.jobs.jobs).toHaveLength(0);
  });

  it('stores a request sent again right after the form expired', async () => {
    const s = await setup();
    const old = token(25 * 3_600_000);
    expect((await submit(lead(s, { token: old }))).body.error.code).toBe('form_expired');
    const res = await request(ctx.app).get(
      `/widget/f/${KEY}/config?${new URLSearchParams({ origin: SITE, token: old })}`,
    );
    expect((await submit(lead(s, { token: res.body.token }))).status).toBe(201);
    expect(await storedLeads()).toHaveLength(1);
  });

  it('rejects expired, invalid and foreign tokens', async () => {
    const s = await setup();
    const expired = await submit(lead(s, { token: token(25 * 3_600_000) }));
    expect(expired.status).toBe(400);
    expect(expired.body.error.code).toBe('form_expired');

    const tampered = await submit(lead(s, { token: `${Date.now() - 60_000}.abc` }));
    expect(tampered.body.error.code).toBe('invalid_token');

    const otherForm = signFormToken(ctx.env.FORM_TOKEN_SECRET, 'other-form', Date.now() - 10_000);
    expect((await submit(lead(s, { token: otherForm }))).body.error.code).toBe('invalid_token');
    expect(await storedLeads()).toHaveLength(0);
  });

  it('only accepts requests from allowed websites', async () => {
    const s = await setup();
    const res = await submit(lead(s, { parentOrigin: 'https://evil.example' }));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('origin_not_allowed');
  });

  it('validates location, phone, consent texts and form field rules', async () => {
    const s = await setup({
      fields: DEFAULT_FORM_FIELDS.map((f) =>
        f.type === 'preferredDate' ? { ...f, required: true } : f,
      ),
    });
    const other = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    const bremen = await createLocation(ctx, other.tenant.id, 'Bremen');

    // A valid date 30 days ahead, so each case fails only on the value it changes.
    const validDate = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    const errorPath = async (overrides: Record<string, unknown>) => {
      const res = await submit(lead(s, { preferredDate: validDate, ...overrides }));
      expect(res.status).toBe(400);
      return (res.body.error.details as Array<{ path: string }>)[0]!.path;
    };

    expect(await errorPath({ locationId: bremen.id })).toBe('locationId');
    expect(await errorPath({ preferredDate: null })).toBe('preferredDate');
    expect(await errorPath({ preferredDate: '2020-01-01' })).toBe('preferredDate');
    expect(await errorPath({ preferredDate: '2027-02-30' })).toBe('preferredDate');
    expect(await errorPath({ preferredDate: '2099-01-01' })).toBe('preferredDate');
    expect(await errorPath({ interest: 'Garage' })).toBe('interest');
    expect(await errorPath({ phone: '123' })).toBe('phone');
    expect(
      await errorPath({ consentTextIds: { ...s.textIds, privacy: s.textIds.marketing } }),
    ).toBe('consentTextIds.privacy');
    expect(await errorPath({ consents: { privacy: false } })).toBe('consents.privacy');
    expect(await storedLeads()).toHaveLength(0);
  });

  const QUESTION: FormField = {
    id: 'f_budget001',
    type: 'number',
    label: { de: 'Budget', en: '' },
    help: { de: '', en: '' },
    required: true,
    options: [],
    width: 'full',
    placeholder: { de: '', en: '' },
  };

  it('stores answers and keeps them after the field was removed from the form', async () => {
    const s = await setup({ fields: [...DEFAULT_FORM_FIELDS, QUESTION] });
    const missing = await submit(lead(s));
    expect(missing.status).toBe(400);
    expect(missing.body.error.details[0].path).toBe('answers.f_budget001');

    expect((await submit(lead(s, { answers: { f_budget001: 15000 } }))).status).toBe(201);
    await ctx.owner.db.update(forms).set({ fields: DEFAULT_FORM_FIELDS });
    const [stored] = await storedLeads();
    expect(stored!.answers).toEqual([
      { fieldId: 'f_budget001', type: 'number', label: 'Budget', value: 15000 },
    ]);
  });

  it('accepts text with characters the database cannot store', async () => {
    const s = await setup({ fields: [...DEFAULT_FORM_FIELDS, { ...QUESTION, type: 'text' }] });
    const body = lead(s, { name: 'Anna\0 Schmidt', answers: { [QUESTION.id]: 'Ja\0 \ud83c' } });
    expect((await submit(body)).status).toBe(201);
    const [stored] = await storedLeads();
    expect(stored!.name).toBe('Anna Schmidt');
    expect(stored!.answers).toMatchObject([{ value: 'Ja' }]);
  });

  it('stores a wished time the branch offers and refuses any other', async () => {
    const s = await setup();
    await ctx.owner.db
      .update(locations)
      .set({ wishDays: [1, 2, 3, 4, 5, 6, 7], wishTimes: ['10:00', '15:00'] });
    const today = todayIn('Europe/Berlin');
    const wish = (preferredDate: string | null, preferredTime: string) =>
      submit(lead(s, { preferredDate, preferredTime }));
    expect((await wish(addDays(today, 1), '15:00')).status).toBe(201);
    const [stored] = await storedLeads();
    // The exact time replaces the time of day.
    expect(stored).toMatchObject({ preferredTime: '15:00', timeWindow: null });

    for (const [day, time, path] of [
      [addDays(today, 1), '11:00', 'preferredTime'],
      [null, '15:00', 'preferredTime'],
      [today, '15:00', 'preferredDate'],
      [addDays(today, 1), '3 PM', 'preferredTime'],
    ] as const) {
      const res = await wish(day, time);
      expect([res.status, res.body.error.details[0].path]).toEqual([400, path]);
    }
    await ctx.owner.db.update(locations).set({ wishDays: [] });
    expect((await wish(addDays(today, 1), '15:00')).status).toBe(400);
    expect(await storedLeads()).toHaveLength(1);
  });

  it('takes tomorrow from the branch, not from the server', async () => {
    const s = await setup();
    await ctx.owner.db
      .update(locations)
      .set({ timezone: 'America/New_York', country: 'US', wishDays: [1, 2, 3, 4, 5, 6, 7] });
    const form = (await findWidgetForm(ctx.appDb.db, KEY))!;
    const send = (preferredDate: string) =>
      createLeadFromWidget(
        ctx.appDb.db,
        form,
        leadIntakeBodySchema.parse(lead(s, { preferredDate, preferredTime: '10:00' })),
        // Still 28 December in New York.
        {
          ip: null,
          userAgent: null,
          duplicateWindowDays: 30,
          now: new Date('2026-12-29T03:00:00Z'),
        },
      );
    await expect(send('2026-12-28')).rejects.toMatchObject({ status: 400 });
    await expect(send('2026-12-29')).resolves.toMatchObject({ duplicateOfLeadId: null });
  });

  it('stores nothing for a consent that was not shown', async () => {
    const s = await setup();
    const { privacy } = s.textIds;
    const shown = { consentTextIds: { privacy } };
    const refused = await submit(lead(s, shown));
    expect(refused.body.error.details[0].path).toBe('consentTextIds.marketing');
    const consents = { privacy: true };
    expect((await submit(lead(s, { ...shown, consents }))).status).toBe(201);
    const rows = await ctx.owner.db.select().from(leadConsents);
    expect(rows.map((r) => [r.kind, r.granted])).toEqual([['privacy', true]]);
  });

  it('stores hidden values as answers and never refuses a request because of them', async () => {
    const hidden = {
      ...QUESTION,
      id: 'f_hidden001',
      type: 'hidden' as const,
      label: { de: 'Kampagne', en: '' },
      required: false,
      param: 'campaign_id',
      defaultValue: 'web',
    };
    const s = await setup({ fields: [...DEFAULT_FORM_FIELDS, hidden] });
    const sent = [
      { f_hidden001: 'herbst\u0000 🍂', f_removed1: 'x' },
      { f_hidden001: 'a'.repeat(500) },
      'broken',
      undefined,
    ];
    for (const values of sent) {
      expect((await submit(lead(s, { hidden: values }))).status).toBe(201);
    }
    expect((await storedLeads()).map((l) => l.answers)).toEqual(
      ['herbst 🍂', 'a'.repeat(200), 'web', 'web'].map((value) => [
        { fieldId: 'f_hidden001', type: 'hidden', label: 'Kampagne', value },
      ]),
    );
  });

  it('converts forms of the old format', async () => {
    const migration = readFileSync(join(MIGRATIONS_FOLDER, '0009_form_fields.sql'), 'utf8');
    const update = migration
      .split('--> statement-breakpoint')
      .find((statement) => statement.includes('UPDATE forms f SET fields'))!;
    const converted = await ctx.owner.db.transaction(async (tx) => {
      // Shadows the real table inside this transaction.
      await tx.execute(
        sql`create temp table forms (id int, fields jsonb, interest_options text[]) on commit drop`,
      );
      await tx.execute(sql`insert into pg_temp.forms values
        (1, '{"preferredDate":{"enabled":true,"required":true},"interest":{"enabled":true,"required":false}}', '{Küche,Bad}'),
        (2, '{"preferredDate":{"enabled":false,"required":false},"interest":{"enabled":false,"required":false}}', '{Küche}'),
        (3, '{"preferredDate":{"enabled":true,"required":false},"interest":{"enabled":true,"required":false}}', '{}')`);
      await tx.execute(sql.raw(update));
      const result = await tx.execute<{ fields: unknown }>(
        sql`select fields from pg_temp.forms order by id`,
      );
      return result.rows.map((row) => formFieldListSchema.parse(row.fields));
    });
    expect(converted.map((fields) => fields.map((f) => f.id))).toEqual([
      ['locationId', 'preferredDate', 'interest', 'name', 'email', 'phone'],
      ['locationId', 'name', 'email', 'phone'],
      ['locationId', 'preferredDate', 'name', 'email', 'phone'],
    ]);
    expect(converted[0]![1]!.required).toBe(true);
    expect(converted[0]![2]!.options.map((o) => o.de)).toEqual(['Küche', 'Bad']);
  });

  it('gives fields a width that keeps the look of existing forms', async () => {
    const migration = readFileSync(join(MIGRATIONS_FOLDER, '0013_form_design.sql'), 'utf8');
    const update = migration
      .split('--> statement-breakpoint')
      .find((statement) => statement.includes('UPDATE forms f SET fields'))!;
    const old = (...ids: string[]) =>
      JSON.stringify(
        ids.map((id) => {
          const field = DEFAULT_FORM_FIELDS.find((f) => f.id === id)!;
          return { ...field, width: undefined, placeholder: undefined };
        }),
      );
    const converted = await ctx.owner.db.transaction(async (tx) => {
      await tx.execute(sql`create temp table forms (id int, fields jsonb) on commit drop`);
      await tx.execute(sql`insert into pg_temp.forms values
        (1, ${old('locationId', 'name', 'email', 'phone')}::jsonb),
        (2, ${old('email', 'name', 'phone', 'locationId')}::jsonb)`);
      await tx.execute(sql.raw(update));
      const result = await tx.execute<{ fields: FormField[] }>(
        sql`select fields from pg_temp.forms order by id`,
      );
      return result.rows.map((row) => row.fields);
    });
    expect(converted.map((fields) => fields.map((f) => [f.id, f.width]))).toEqual([
      [
        ['locationId', 'full'],
        ['name', 'full'],
        ['email', 'half'],
        ['phone', 'half'],
      ],
      [
        ['email', 'full'],
        ['name', 'full'],
        ['phone', 'full'],
        ['locationId', 'full'],
      ],
    ]);
    expect(converted[0]![0]!.placeholder).toEqual({ de: '', en: '' });
  });

  it('refuses values of removed fields instead of losing them', async () => {
    const s = await setup({
      fields: DEFAULT_FORM_FIELDS.filter(
        (f) => f.type !== 'preferredDate' && f.type !== 'interest',
      ),
    });
    const removed = async (values: Record<string, unknown>) => {
      const empty = { preferredDate: null, timeWindow: null, interest: null };
      const res = await submit(lead(s, { ...empty, ...values }));
      return res.status === 201 ? null : res.body.error.details[0].path;
    };
    expect(await removed({ timeWindow: 'afternoon' })).toBe('fields.preferredDate');
    expect(await removed({ interest: 'Küche' })).toBe('fields.interest');
    expect(await removed({ answers: { f_budget001: 15000 } })).toBe('answers.f_budget001');
    expect(await storedLeads()).toHaveLength(0);
    expect(await removed({})).toBeNull();
  });

  it('neither requires nor stores fields that are not shown', async () => {
    const box = { ...QUESTION, id: 'f_planning1', type: 'checkbox' as const, required: false };
    const showIf = { fieldId: box.id, values: ['true'] };
    const conditional = (type: 'preferredDate' | 'interest') => ({
      ...DEFAULT_FORM_FIELDS.find((f) => f.type === type)!,
      required: true,
      showIf,
    });
    const s = await setup({
      fields: [
        ...DEFAULT_FORM_FIELDS.filter((f) => f.type !== 'preferredDate' && f.type !== 'interest'),
        box,
        conditional('preferredDate'),
        conditional('interest'),
        { ...QUESTION, showIf },
      ],
    });
    expect((await submit(lead(s, { answers: { [QUESTION.id]: 15000 } }))).status).toBe(201);
    const [stored] = await storedLeads();
    expect(stored).toMatchObject({
      preferredDate: null,
      timeWindow: null,
      interest: null,
      interestLabel: null,
      answers: [],
    });
    const shown = await submit(
      lead(s, { preferredDate: null, timeWindow: null, answers: { [box.id]: true } }),
    );
    expect(shown.status).toBe(400);
    expect(shown.body.error.details[0].path).toBe('preferredDate');
  });

  it('stores what the form called the interest', async () => {
    const s = await setup({
      fields: DEFAULT_FORM_FIELDS.map((f) =>
        f.type === 'interest' ? { ...f, label: { de: 'Welcher Raum?', en: '' } } : f,
      ),
    });
    await submit(lead(s));
    await ctx.owner.db.update(forms).set({ fields: DEFAULT_FORM_FIELDS });
    await submit(lead(s));
    expect((await storedLeads()).map((l) => l.interestLabel)).toEqual(['Welcher Raum?', null]);
  });

  it('keeps leads of one tenant invisible to another', async () => {
    const s = await setup();
    await submit(lead(s));
    const other = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    const visible = (tenantId: string) =>
      withContext(ctx.appDb.db, { tenantId }, async (tx) => ({
        leads: await tx.select().from(leads),
        consents: await tx.select().from(leadConsents),
        events: await tx.select().from(leadEvents),
        forms: await tx.select().from(forms),
      }));

    const own = await visible(s.weber.tenant.id);
    expect(own.leads).toHaveLength(1);
    expect(own.consents).toHaveLength(3);
    const foreign = await visible(other.tenant.id);
    expect(foreign).toEqual({ leads: [], consents: [], events: [], forms: [] });
  });

  it('copies a form as an inactive one without its webhooks', async () => {
    const s = await setup({ accentColor: '#0B4F7C' });
    await ctx.owner.db.insert(webhooks).values({
      tenantId: s.weber.tenant.id,
      formId: s.form.id,
      name: 'CRM',
      url: 'https://crm.example/hook',
    });
    await createMember(ctx, s.weber, 'tobias@weber.example', 'marketing');
    const marketing = api(ctx, await login(ctx, 'tobias@weber.example'));

    const first = await marketing.post(`/forms/${s.form.id}/copy`);
    expect(first.status).toBe(201);
    expect(first.body.form).toMatchObject({
      name: 'Website (Kopie)',
      active: false,
      allowedOrigins: [SITE],
      accentColor: '#0B4F7C',
      fields: DEFAULT_FORM_FIELDS,
    });
    expect(first.body.form.publicKey).not.toBe(KEY);
    const second = await marketing.post(`/forms/${s.form.id}/copy`);
    expect(second.body.form.name).toBe('Website (Kopie 2)');
    expect(await ctx.owner.db.select().from(webhooks)).toHaveLength(1);

    const other = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    await createMember(ctx, other, 'nina@brandt.example', 'marketing');
    const stranger = api(ctx, await login(ctx, 'nina@brandt.example'));
    expect((await stranger.post(`/forms/${s.form.id}/copy`)).status).toBe(404);
  });

  it('keeps the name of a copy within the limit', async () => {
    const s = await setup({ name: 'x'.repeat(100) });
    await createMember(ctx, s.weber, 'tobias@weber.example', 'marketing');
    const marketing = api(ctx, await login(ctx, 'tobias@weber.example'));
    const { body } = await marketing.post(`/forms/${s.form.id}/copy`);
    expect(body.form.name).toBe(`${'x'.repeat(92)} (Kopie)`);
  });

  it('does not delete a form that received requests', async () => {
    const s = await setup();
    expect((await submit(lead(s))).status).toBe(201);
    await createMember(ctx, s.weber, 'tobias@weber.example', 'marketing');
    const marketing = await login(ctx, 'tobias@weber.example');
    const res = await api(ctx, marketing).delete(`/forms/${s.form.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('form_in_use');
    const [row] = await ctx.owner.db.select({ formId: leads.formId }).from(leads);
    expect(row!.formId).toBe(s.form.id);
  });

  it('rate limits submissions per IP', async () => {
    const s = await setup();
    const statuses: number[] = [];
    for (let i = 0; i < ctx.env.INTAKE_RATE_LIMIT_PER_IP + 1; i++) {
      // Honeypot submissions are cheap and still count.
      statuses.push((await submit(lead(s, { website: 'x' }))).status);
    }
    expect(statuses.at(-1)).toBe(429);
    expect(statuses.slice(0, -1).every((status) => status === 201)).toBe(true);
  });
});

describeDb('forms API', () => {
  const ctx = useTestContext();

  it('lets form editors manage forms and logs changes', async () => {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    await createMember(ctx, weber, 'tobias@weber.example', 'marketing');
    const hamburg = await createLocation(ctx, weber.tenant.id, 'Hamburg');
    await createMember(ctx, weber, 'lars@weber.example', 'store_lead', [hamburg.id]);
    const marketing = await login(ctx, 'tobias@weber.example');
    const storeLead = await login(ctx, 'lars@weber.example');

    const created = await api(ctx, marketing)
      .post('/forms')
      .send({
        name: 'Website',
        allowedOrigins: ['www.kuechenstudio-weber.example/kontakt'],
        privacyPolicyUrl: `${SITE}/datenschutz`,
      });
    expect(created.status).toBe(201);
    expect(created.body.form.allowedOrigins).toEqual([SITE]);
    expect(created.body.form.publicKey).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(created.body.embed.scriptUrl).toBe(`${ctx.env.PUBLIC_API_URL}/widget.js`);

    const duplicate = await api(ctx, marketing)
      .post('/forms')
      .send({ name: 'Website', privacyPolicyUrl: `${SITE}/datenschutz` });
    expect(duplicate.status).toBe(409);

    const updated = await api(ctx, marketing)
      .patch(`/forms/${created.body.form.id}`)
      .send({ active: false });
    expect(updated.status).toBe(200);
    expect(updated.body.form.active).toBe(false);

    const design = {
      fields: [...DEFAULT_FORM_FIELDS].reverse(),
      texts: { ...EMPTY_FORM_TEXTS, title: { de: 'Beratung anfragen', en: '' } },
      accentColor: '#0B4F7C',
      design: { ...DEFAULT_DESIGN, radius: 12, labels: 'left' },
      thanks: {
        responseTime: { de: 'innerhalb von 24 Stunden', en: 'within 24 hours' },
        showSummary: true,
        redirectUrl: `${SITE}/danke`,
      },
    };
    const designed = await api(ctx, marketing).patch(`/forms/${created.body.form.id}`).send(design);
    expect(designed.status).toBe(200);
    expect(designed.body.form).toMatchObject(design);
    const withoutPhone = await api(ctx, marketing)
      .patch(`/forms/${created.body.form.id}`)
      .send({ fields: DEFAULT_FORM_FIELDS.filter((f) => f.id !== 'phone') });
    expect(withoutPhone.status).toBe(400);

    expect((await api(ctx, marketing).get('/forms')).body.forms).toHaveLength(1);
    expect((await api(ctx, storeLead).get('/forms')).status).toBe(403);
    expect(
      (await api(ctx, storeLead).post('/forms').send({ name: 'X', privacyPolicyUrl: SITE })).status,
    ).toBe(403);

    const path = `/forms/${created.body.form.id}`;
    expect((await api(ctx, storeLead).delete(path)).status).toBe(403);
    const brandt = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    await createMember(ctx, brandt, 'katrin@brandt.example', 'owner');
    const foreign = await login(ctx, 'katrin@brandt.example');
    expect((await api(ctx, foreign).delete(path)).status).toBe(404);
    expect((await api(ctx, marketing).delete(path)).status).toBe(204);
    expect((await api(ctx, marketing).get('/forms')).body.forms).toHaveLength(0);

    const actions = await ctx.owner.db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(eq(auditLogs.entityType, 'form'))
      .orderBy(asc(auditLogs.id));
    expect(actions.map((a) => a.action)).toEqual([
      'form.created',
      'form.updated',
      'form.updated',
      'form.deleted',
    ]);
  });
});
