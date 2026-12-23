import { DEFAULT_FORM_FIELDS, EMPTY_FORM_TEXTS } from '@showflow/shared';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { auditLogs, forms, webhookDeliveries, webhooks } from '../src/db/schema.js';
import { webhookSecret } from '../src/webhooks/sign.js';
import { api, createMember, createTenant, describeDb, login, useTestContext } from './helpers.js';

const SITE = 'https://www.kuechenstudio-weber.example';
const HOOK = { name: 'CRM', url: 'https://hooks.example.com/t/secret-path' };

describeDb('webhook settings', () => {
  const ctx = useTestContext();

  async function setup() {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    await createMember(ctx, weber, 'jonas@weber.example', 'owner');
    const form = await createForm(weber.tenant.id, 'weber-form');
    const client = api(ctx, await login(ctx, 'jonas@weber.example'));
    return { weber, form, client };
  }

  async function createForm(tenantId: string, publicKey: string) {
    const [form] = await ctx.owner.db
      .insert(forms)
      .values({
        tenantId,
        publicKey,
        name: 'Website',
        allowedOrigins: [SITE],
        privacyPolicyUrl: `${SITE}/datenschutz`,
        fields: DEFAULT_FORM_FIELDS,
        texts: EMPTY_FORM_TEXTS,
      })
      .returning();
    return form!;
  }

  it('creates, lists, changes and deletes a webhook', async () => {
    const { form, client } = await setup();
    const created = await client.post(`/forms/${form.id}/webhooks`).send(HOOK);
    expect(created.status).toBe(201);
    const hook = created.body.webhook;
    expect(hook).toMatchObject({ ...HOOK, formId: form.id, active: true });
    expect(hook.secret).toBe(webhookSecret(ctx.env.WEBHOOK_SIGNING_KEY, hook.id, 1));

    const changed = await client.patch(`/webhooks/${hook.id}`).send({ active: false });
    expect(changed.body.webhook).toMatchObject({ ...HOOK, active: false });
    const list = await client.get(`/forms/${form.id}/webhooks`);
    expect(list.headers['cache-control']).toBe('no-store');
    expect(list.body.webhooks).toEqual([changed.body.webhook]);

    expect((await client.delete(`/webhooks/${hook.id}`)).status).toBe(204);
    expect((await client.get(`/forms/${form.id}/webhooks`)).body.webhooks).toEqual([]);
  });

  it('gives another secret after rotation', async () => {
    const { form, client } = await setup();
    const { webhook } = (await client.post(`/forms/${form.id}/webhooks`).send(HOOK)).body;
    const res = await client.post(`/webhooks/${webhook.id}/rotate-secret`);
    expect(res.status).toBe(200);
    expect(res.body.webhook.secret).toBe(webhookSecret(ctx.env.WEBHOOK_SIGNING_KEY, webhook.id, 2));
    expect(res.body.webhook.secret).not.toBe(webhook.secret);
  });

  it('refuses a role without personal data access', async () => {
    const { weber, form, client } = await setup();
    const { webhook } = (await client.post(`/forms/${form.id}/webhooks`).send(HOOK)).body;
    await createMember(ctx, weber, 'tobias@weber.example', 'marketing');
    const marketing = api(ctx, await login(ctx, 'tobias@weber.example'));
    const responses = [
      await marketing.get(`/forms/${form.id}/webhooks`),
      await marketing.post(`/forms/${form.id}/webhooks`).send(HOOK),
      await marketing.patch(`/webhooks/${webhook.id}`).send({ url: 'https://evil.example/' }),
      await marketing.delete(`/webhooks/${webhook.id}`),
      await marketing.post(`/webhooks/${webhook.id}/rotate-secret`),
      await marketing.post(`/webhooks/${webhook.id}/test`),
      await marketing.get(`/webhooks/${webhook.id}/deliveries`),
    ];
    expect(responses.map((r) => r.status)).toEqual(Array(7).fill(403));
    const [stored] = await ctx.owner.db.select().from(webhooks);
    expect(stored).toMatchObject({ url: HOOK.url, secretVersion: 1 });
  });

  it('does not show webhooks of another tenant', async () => {
    const { client } = await setup();
    const brandt = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    const other = await createForm(brandt.tenant.id, 'brandt-form');
    const [hook] = await ctx.owner.db
      .insert(webhooks)
      .values({ tenantId: brandt.tenant.id, formId: other.id, ...HOOK })
      .returning();
    const responses = [
      await client.get(`/forms/${other.id}/webhooks`),
      await client.post(`/forms/${other.id}/webhooks`).send(HOOK),
      await client.patch(`/webhooks/${hook!.id}`).send({ active: false }),
      await client.delete(`/webhooks/${hook!.id}`),
      await client.post(`/webhooks/${hook!.id}/rotate-secret`),
      await client.post(`/webhooks/${hook!.id}/test`),
      await client.get(`/webhooks/${hook!.id}/deliveries`),
    ];
    expect(responses.map((r) => r.status)).toEqual(Array(7).fill(404));
  });

  it('limits a form to 10 webhooks', async () => {
    const { form, client } = await setup();
    for (let i = 0; i < 10; i++) {
      expect((await client.post(`/forms/${form.id}/webhooks`).send(HOOK)).status).toBe(201);
    }
    const res = await client.post(`/forms/${form.id}/webhooks`).send(HOOK);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('webhook_limit');
  });

  it('rejects http, credentials in the URL and other ports', async () => {
    const { form, client } = await setup();
    for (const url of [
      'http://hooks.example.com/',
      'https://user:pass@hooks.example.com/',
      'https://hooks.example.com:8443/',
    ]) {
      const res = await client.post(`/forms/${form.id}/webhooks`).send({ ...HOOK, url });
      expect(res.status, url).toBe(400);
    }
  });

  it('logs changes without the secret and with the host only', async () => {
    const { form, client } = await setup();
    const { webhook } = (await client.post(`/forms/${form.id}/webhooks`).send(HOOK)).body;
    await client.patch(`/webhooks/${webhook.id}`).send({ active: false });
    const rotated = await client.post(`/webhooks/${webhook.id}/rotate-secret`);
    await client.delete(`/webhooks/${webhook.id}`);

    const entries = await ctx.owner.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entityType, 'webhook'))
      .orderBy(auditLogs.id);
    expect(entries.map((e) => e.action)).toEqual([
      'webhook.created',
      'webhook.updated',
      'webhook.secret_rotated',
      'webhook.deleted',
    ]);
    expect(entries[1]!.metadata).toEqual({
      name: 'CRM',
      host: 'hooks.example.com',
      fields: ['active'],
    });
    const text = JSON.stringify(entries);
    expect(text).not.toContain('secret-path');
    expect(text).not.toContain(webhook.secret);
    expect(text).not.toContain(rotated.body.webhook.secret);
  });

  it('queues a test, lists it and limits how many can be sent', async () => {
    const { weber, form, client } = await setup();
    const { webhook } = (await client.post(`/forms/${form.id}/webhooks`).send(HOOK)).body;
    const res = await client.post(`/webhooks/${webhook.id}/test`);
    expect(res.status).toBe(202);
    const [delivery] = await ctx.owner.db.select().from(webhookDeliveries);
    expect(delivery).toMatchObject({ webhookId: webhook.id, leadId: null, status: 'queued' });
    expect(ctx.jobs.jobs).toEqual([
      expect.objectContaining({
        name: 'webhook-send',
        data: { tenantId: weber.tenant.id, deliveryId: delivery!.id },
      }),
    ]);
    const list = await client.get(`/webhooks/${webhook.id}/deliveries`);
    expect(list.body.deliveries).toEqual([
      expect.objectContaining({ id: delivery!.id, leadId: null, status: 'queued', attempts: 0 }),
    ]);

    for (let i = 0; i < 9; i++) await client.post(`/webhooks/${webhook.id}/test`);
    expect((await client.post(`/webhooks/${webhook.id}/test`)).status).toBe(429);
  });
});
