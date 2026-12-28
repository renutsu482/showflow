import { DEFAULT_FORM_FIELDS, EMPTY_FORM_TEXTS, MAX_CODE_BYTES } from '@showflow/shared';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { expect, it } from 'vitest';

import { auditLogs, forms, locations } from '../src/db/schema.js';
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
const CODE =
  '<p>marker-4711</p><div data-showflow-consents></div><script>showflow.submit({})</script>';
const NEW_FORM = {
  name: 'Beratung',
  custom: true,
  allowedOrigins: [SITE],
  privacyPolicyUrl: `${SITE}/datenschutz`,
};

describeDb('custom forms', () => {
  const ctx = useTestContext();

  async function setup() {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    await createMember(ctx, weber, 'jonas@weber.example', 'owner');
    await createMember(ctx, weber, 'tobias@weber.example', 'marketing');
    const hamburg = await createLocation(ctx, weber.tenant.id, 'Hamburg');
    const owner = api(ctx, await login(ctx, 'jonas@weber.example'));
    const created = await owner.post('/forms').send(NEW_FORM);
    expect(created.status).toBe(201);
    const form = created.body.form as { id: string; publicKey: string };
    return { weber, hamburg, owner, created: created.body.form, form, path: `/forms/${form.id}` };
  }

  /** A custom form that visitors can see. */
  async function live() {
    const s = await setup();
    expect((await s.owner.put(`${s.path}/code`).send({ code: CODE })).status).toBe(200);
    expect((await s.owner.patch(s.path).send({ active: true })).status).toBe(200);
    return s;
  }

  it('creates custom forms inactive and only for roles that may see all requests', async () => {
    const s = await setup();
    expect(s.created).toMatchObject({ custom: true, active: false });
    expect((await s.owner.get(`${s.path}/code`)).body).toEqual({ code: '' });

    const marketing = api(ctx, await login(ctx, 'tobias@weber.example'));
    const refused = await marketing.post('/forms').send({ ...NEW_FORM, name: 'Andere' });
    expect(refused.status).toBe(403);
    expect((await marketing.get(`${s.path}/code`)).status).toBe(403);
    expect((await marketing.put(`${s.path}/code`).send({ code: CODE })).status).toBe(403);
    // Without code rights the form's other settings can still be changed.
    expect((await marketing.patch(s.path).send({ name: 'Beratung 2' })).status).toBe(200);
  });

  it('keeps the code out of lists, answers and the audit log', async () => {
    const s = await live();
    const answers = [
      await s.owner.get('/forms'),
      await s.owner.patch(s.path).send({ name: 'Neu' }),
      await s.owner.post(`${s.path}/copy`),
    ];
    for (const res of answers) {
      expect(res.status).toBeLessThan(300);
      expect(JSON.stringify(res.body)).toContain('"custom":true');
      expect(JSON.stringify(res.body)).not.toContain('marker-4711');
      expect(JSON.stringify(res.body)).not.toContain('customCode');
    }
    const entries = await ctx.owner.db.select().from(auditLogs);
    expect(JSON.stringify(entries)).not.toContain('marker-4711');
    expect(entries.map((e) => e.metadata)).toContainEqual({ name: 'Beratung', fields: ['code'] });
  });

  it('copies the code', async () => {
    const s = await live();
    const copy = (await s.owner.post(`${s.path}/copy`)).body.form;
    expect(copy).toMatchObject({ custom: true, active: false });
    expect((await s.owner.get(`/forms/${copy.id}/code`)).body.code).toBe(CODE);
  });

  it('answers 404 for standard forms and other tenants', async () => {
    const s = await setup();
    const standard = await s.owner.post('/forms').send({ ...NEW_FORM, name: 'S', custom: false });
    expect(standard.body.form).toMatchObject({ custom: false, active: true });
    const path = `/forms/${standard.body.form.id}/code`;
    expect((await s.owner.get(path)).status).toBe(404);
    expect((await s.owner.put(path).send({ code: CODE })).status).toBe(404);

    const brandt = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    await createMember(ctx, brandt, 'katrin@brandt.example', 'owner');
    const foreign = api(ctx, await login(ctx, 'katrin@brandt.example'));
    expect((await foreign.get(`${s.path}/code`)).status).toBe(404);
    expect((await foreign.put(`${s.path}/code`).send({ code: CODE })).status).toBe(404);
  });

  it('accepts up to 1 MB, also when JSON makes it longer', async () => {
    const s = await setup();
    const put = (code: string) => s.owner.put(`${s.path}/code`).send({ code });
    expect((await put('\u0001'.repeat(MAX_CODE_BYTES))).status).toBe(200);
    expect((await put('a'.repeat(MAX_CODE_BYTES + 1))).status).toBe(400);
  });

  it('is only active with complete code', async () => {
    const s = await setup();
    const incomplete = await s.owner.patch(s.path).send({ active: true });
    expect(incomplete.status).toBe(409);
    expect(incomplete.body.error.code).toBe('code_incomplete');

    // An inactive form can be saved half finished.
    expect((await s.owner.put(`${s.path}/code`).send({ code: '<p>' })).status).toBe(200);
    expect((await s.owner.put(`${s.path}/code`).send({ code: CODE })).status).toBe(200);
    expect((await s.owner.patch(s.path).send({ active: true })).status).toBe(200);

    const broken = await s.owner.put(`${s.path}/code`).send({ code: '<p>' });
    expect(broken.status).toBe(409);
    expect((await s.owner.get(`${s.path}/code`)).body.code).toBe(CODE);
  });

  it('gives the form page the code and the details of the branches', async () => {
    const s = await live();
    await ctx.owner.db
      .update(locations)
      .set({ phone: '+49 40 123456', photoUrl: 'https://img.example/hh.jpg' })
      .where(eq(locations.id, s.hamburg.id));
    const url = `/widget/f/${s.form.publicKey}/config`;
    const config = await request(ctx.app).get(url).query({ origin: SITE });
    expect(config.body.code).toBe(CODE);
    expect(config.body.locations[0]).toMatchObject({
      name: 'Hamburg',
      phone: '+49 40 123456',
      photoUrl: 'https://img.example/hh.jpg',
      wishDays: [1, 2, 3, 4, 5, 6],
      wishTimes: ['10:00', '12:00', '14:00', '16:00'],
    });
    expect(config.body.locations[0]).toHaveProperty('street');
    expect(config.body.locations[0]).toHaveProperty('postalCode');

    // Standard forms do not publish what they do not show.
    await ctx.owner.db.insert(forms).values({
      tenantId: s.weber.tenant.id,
      publicKey: 'standard',
      name: 'Standard',
      allowedOrigins: [SITE],
      privacyPolicyUrl: `${SITE}/datenschutz`,
      fields: DEFAULT_FORM_FIELDS,
      texts: EMPTY_FORM_TEXTS,
    });
    const plain = await request(ctx.app).get('/widget/f/standard/config').query({ origin: SITE });
    expect(plain.body).not.toHaveProperty('code');
    expect(plain.body.locations[0]).not.toHaveProperty('phone');
    expect((await request(ctx.app).get('/widget/f/standard/custom')).status).toBe(404);
  });

  it('serves the inner page isolated', async () => {
    const s = await live();
    await ctx.owner.db
      .update(locations)
      .set({ photoUrl: 'https://img.example/hh.jpg' })
      .where(eq(locations.id, s.hamburg.id));
    // Both are valid addresses, but not harmless in a header.
    await createLocation(ctx, s.weber.tenant.id, 'Berlin', {
      photoUrl: 'https://evil.example;connect-src/x.jpg',
    });
    await createLocation(ctx, s.weber.tenant.id, 'Köln', { photoUrl: 'https://a.example,b/x' });

    const page = await request(ctx.app).get(`/widget/f/${s.form.publicKey}/custom`);
    expect(page.status).toBe(200);
    const origin = new URL(ctx.env.PUBLIC_API_URL).origin;
    expect(page.headers['content-security-policy']).toBe(
      [
        'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox',
        "default-src 'none'",
        `script-src 'unsafe-inline' ${origin}`,
        "style-src 'unsafe-inline'",
        'img-src data: https://img.example',
        'font-src data:',
        "connect-src 'none'",
        "form-action 'none'",
        "base-uri 'none'",
        `frame-ancestors ${origin} ${SITE}`,
      ].join('; '),
    );
    expect(page.headers).not.toHaveProperty('x-frame-options');
    expect(page.headers['cache-control']).toBe('no-store');
    expect(page.text).toContain(`${ctx.env.PUBLIC_API_URL}/widget/assets/bridge.js?v=`);
    // The code comes by message, so opening the address shows nothing.
    expect(page.text).not.toContain('marker-4711');

    await s.owner.patch(s.path).send({ active: false });
    const inactive = await request(ctx.app).get(`/widget/f/${s.form.publicKey}/custom`);
    expect(inactive.status).toBe(404);

    const preview = await request(ctx.app).get('/widget/preview/custom');
    const csp = preview.headers['content-security-policy']!;
    expect(csp).toContain('img-src data: https:;');
    expect(csp).toContain('sandbox allow-scripts');
    expect(csp).not.toContain('allow-same-origin');
    expect(csp).toContain(`frame-ancestors ${origin} ${ctx.env.ALLOWED_ORIGINS.join(' ')}`);
  });
});
