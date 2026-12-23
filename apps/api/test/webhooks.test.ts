import { Writable } from 'node:stream';

import { DEFAULT_FORM_FIELDS, EMPTY_FORM_TEXTS, type FormField } from '@showflow/shared';
import { eq } from 'drizzle-orm';
import { pino } from 'pino';
import request from 'supertest';
import { expect, it, vi } from 'vitest';

import {
  auditLogs,
  consentTexts,
  forms,
  leads,
  webhookDeliveries,
  webhooks,
} from '../src/db/schema.js';
import { sweep, type WorkerDeps } from '../src/jobs/handlers.js';
import { createMemoryQueue } from '../src/jobs/queue.js';
import { createMemoryMailer } from '../src/mail/mailer.js';
import { createMemorySms } from '../src/sms/provider.js';
import { deliverWebhook, purgeWebhookDeliveries, RETRY_MINUTES } from '../src/webhooks/deliver.js';
import {
  BlockedAddressError,
  WebhookTimeoutError,
  type WebhookPost,
} from '../src/webhooks/post.js';
import { signature, webhookSecret } from '../src/webhooks/sign.js';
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
    expect(created.headers['cache-control']).toBe('no-store');
    const hook = created.body.webhook;
    expect(hook).toMatchObject({ ...HOOK, formId: form.id, active: true });
    expect(hook.secret).toBe(webhookSecret(ctx.env.WEBHOOK_SIGNING_KEY, hook.id, 1));

    const changed = await client.patch(`/webhooks/${hook.id}`).send({ active: false });
    expect(changed.body.webhook).toMatchObject({ ...HOOK, active: false });
    const list = await client.get(`/forms/${form.id}/webhooks`);
    expect(list.headers['cache-control']).toBe('no-store');
    expect(list.body.webhooks).toEqual([{ ...changed.body.webhook, lastDelivery: null }]);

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

    await ctx.owner.db.insert(webhookDeliveries).values({
      tenantId: weber.tenant.id,
      webhookId: webhook.id,
      status: 'sent',
      createdAt: new Date(Date.now() - 60_000),
    });
    const hooks = (await client.get(`/forms/${form.id}/webhooks`)).body.webhooks;
    expect(hooks).toHaveLength(1);
    expect(hooks[0].lastDelivery).toMatchObject({ status: 'queued', lastError: null });

    for (let i = 0; i < 9; i++) await client.post(`/webhooks/${webhook.id}/test`);
    expect((await client.post(`/webhooks/${webhook.id}/test`)).status).toBe(429);
  });
});

describeDb('webhook delivery', () => {
  const ctx = useTestContext();
  const KEY = 'weber-form';
  const MINUTE = 60_000;

  const question: FormField = {
    id: 'f_budget0001',
    type: 'number',
    label: { de: 'Budget in Euro', en: '' },
    help: { de: '', en: '' },
    required: false,
    options: [],
    width: 'full',
    placeholder: { de: '', en: '' },
  };

  /** A form with one webhook and one request from the widget. */
  async function setup() {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    const tenantId = weber.tenant.id;
    await createMember(ctx, weber, 'jonas@weber.example', 'owner');
    const hamburg = await createLocation(ctx, tenantId, 'Hamburg');
    const [form] = await ctx.owner.db
      .insert(forms)
      .values({
        tenantId,
        publicKey: KEY,
        name: 'Website',
        allowedOrigins: [SITE],
        privacyPolicyUrl: `${SITE}/datenschutz`,
        fields: [...DEFAULT_FORM_FIELDS, question],
        texts: EMPTY_FORM_TEXTS,
      })
      .returning();
    const [hook] = await ctx.owner.db
      .insert(webhooks)
      .values({ tenantId, formId: form!.id, ...HOOK })
      .returning();
    return { weber, tenantId, hamburg, form: form!, hook: hook! };
  }

  async function submit(locationId: string) {
    const texts = await ctx.owner.db
      .select()
      .from(consentTexts)
      .where(eq(consentTexts.locale, 'de'))
      .orderBy(consentTexts.version);
    const res = await request(ctx.app)
      .post(`/widget/f/${KEY}/leads`)
      .send({
        token: signFormToken(ctx.env.FORM_TOKEN_SECRET, KEY, Date.now() - 10_000),
        website: '',
        parentOrigin: SITE,
        locale: 'de',
        locationId,
        preferredDate: null,
        timeWindow: 'afternoon',
        interest: null,
        name: 'Anna Schmidt',
        email: 'anna.schmidt@example.com',
        phone: '+49 30 12345678',
        answers: { [question.id]: 12000 },
        consents: { privacy: true, marketing: true, sms: false },
        consentTextIds: Object.fromEntries(texts.map((t) => [t.kind, t.id])),
        attribution: { utmCampaign: 'herbst', landingPage: SITE },
      });
    expect(res.status).toBe(201);
  }

  const deliveries = () => ctx.owner.db.select().from(webhookDeliveries);

  function worker(post: WebhookPost, at = new Date()) {
    const clock = { now: at };
    const lines: string[] = [];
    const jobs = createMemoryQueue();
    const mailer = createMemoryMailer();
    const deps: WorkerDeps = {
      env: ctx.env,
      db: ctx.appDb.db,
      mailer,
      sms: createMemorySms(),
      jobs,
      logger: pino(
        { level: 'trace' },
        new Writable({
          write(chunk, _encoding, done) {
            lines.push(String(chunk));
            done();
          },
        }),
      ),
      postWebhook: post,
      now: () => clock.now,
    };
    return { deps, jobs, clock, lines, mails: mailer.messages };
  }

  const answers = (status: number) => vi.fn<WebhookPost>(async () => ({ status }));

  it('creates one delivery per active webhook together with the lead', async () => {
    const s = await setup();
    await ctx.owner.db
      .insert(webhooks)
      .values({ tenantId: s.tenantId, formId: s.form.id, ...HOOK, name: 'Off', active: false });
    await submit(s.hamburg.id);
    const [lead] = await ctx.owner.db.select().from(leads);
    const rows = await deliveries();
    expect(rows).toEqual([
      expect.objectContaining({ webhookId: s.hook.id, leadId: lead!.id, status: 'queued' }),
    ]);
    expect(ctx.jobs.jobs).toContainEqual(
      expect.objectContaining({
        name: 'webhook-send',
        data: { tenantId: s.tenantId, deliveryId: rows[0]!.id },
      }),
    );

    // Moving the request to another branch notifies that branch, not the webhook again.
    const berlin = await createLocation(ctx, s.tenantId, 'Berlin');
    const client = api(ctx, await login(ctx, 'jonas@weber.example'));
    await client.patch(`/leads/${lead!.id}`).send({ locationId: berlin.id });
    expect(await deliveries()).toHaveLength(1);
  });

  it('sends the signed request and records the status', async () => {
    const s = await setup();
    await submit(s.hamburg.id);
    const [delivery] = await deliveries();
    const post = answers(204);
    const { deps, clock } = worker(post);
    await deliverWebhook(deps, { tenantId: s.tenantId, deliveryId: delivery!.id });

    expect(post).toHaveBeenCalledOnce();
    const [url, body, headers] = post.mock.calls[0]!;
    expect(url).toBe(HOOK.url);
    const secret = webhookSecret(ctx.env.WEBHOOK_SIGNING_KEY, s.hook.id, 1);
    expect(headers).toEqual({
      'Content-Type': 'application/json',
      'User-Agent': 'Showflow-Webhook/1',
      'X-Showflow-Delivery': delivery!.id,
      'X-Showflow-Signature': signature(secret, Math.floor(clock.now.getTime() / 1000), body),
    });
    expect(JSON.parse(body)).toMatchObject({
      id: delivery!.id,
      type: 'lead.created',
      form: { id: s.form.id, name: 'Website' },
      lead: {
        id: delivery!.leadId,
        name: 'Anna Schmidt',
        email: 'anna.schmidt@example.com',
        location: { id: s.hamburg.id, name: 'Hamburg' },
        answers: [{ fieldId: question.id, label: 'Budget in Euro', value: 12000 }],
        consents: { privacy: true, marketing: true, sms: false },
        attribution: { utmCampaign: 'herbst' },
      },
    });
    const [sent] = await deliveries();
    expect(sent).toMatchObject({
      status: 'sent',
      attempts: 1,
      responseStatus: 204,
      lastError: null,
    });
    expect(sent!.finishedAt).not.toBeNull();

    // A repeated job does nothing.
    await deliverWebhook(deps, { tenantId: s.tenantId, deliveryId: delivery!.id });
    expect(post).toHaveBeenCalledOnce();
  });

  it('plans the next attempt after a failure and gives up after six', async () => {
    const s = await setup();
    await submit(s.hamburg.id);
    const [delivery] = await deliveries();
    const job = { tenantId: s.tenantId, deliveryId: delivery!.id };
    const post = answers(500);
    const { deps, jobs, clock } = worker(post);
    for (const minutes of RETRY_MINUTES) {
      await deliverWebhook(deps, job);
      const next = new Date(clock.now.getTime() + minutes * MINUTE);
      const [row] = await deliveries();
      expect(row).toMatchObject({ status: 'queued', responseStatus: 500, lastError: 'http_500' });
      expect(row!.nextAttemptAt).toEqual(next);
      expect(jobs.jobs.at(-1)).toEqual({
        name: 'webhook-send',
        data: job,
        options: { startAfter: next, singletonKey: delivery!.id },
      });
      // Too early: nothing is sent.
      const calls = post.mock.calls.length;
      await deliverWebhook(deps, job);
      expect(post).toHaveBeenCalledTimes(calls);
      clock.now = next;
    }
    await deliverWebhook(deps, job);
    expect(post).toHaveBeenCalledTimes(6);
    expect((await deliveries())[0]).toMatchObject({ status: 'failed', attempts: 6 });
    expect(jobs.jobs).toHaveLength(RETRY_MINUTES.length);
  });

  it('sends at once when the clock of the database is slightly ahead', async () => {
    const s = await setup();
    await submit(s.hamburg.id);
    const [delivery] = await deliveries();
    const post = answers(200);
    const { deps } = worker(post, new Date(delivery!.nextAttemptAt.getTime() - 2000));
    await deliverWebhook(deps, { tenantId: s.tenantId, deliveryId: delivery!.id });
    expect(post).toHaveBeenCalledOnce();
  });

  it('does not send twice while an attempt is running', async () => {
    const s = await setup();
    await submit(s.hamburg.id);
    const [delivery] = await deliveries();
    const job = { tenantId: s.tenantId, deliveryId: delivery!.id };
    let answer: (value: { status: number }) => void = () => undefined;
    const post = vi.fn<WebhookPost>(() => new Promise((done) => (answer = done)));
    const { deps } = worker(post);
    const running = deliverWebhook(deps, job);
    await vi.waitFor(() => expect(post).toHaveBeenCalledOnce());
    await deliverWebhook(deps, job);
    expect(post).toHaveBeenCalledOnce();
    answer({ status: 200 });
    await running;
    expect((await deliveries())[0]).toMatchObject({ status: 'sent', attempts: 1 });
  });

  it('sweep picks up a delivery whose worker died', async () => {
    const s = await setup();
    await submit(s.hamburg.id);
    const { deps, jobs } = worker(answers(200));
    expect(await sweep(deps)).toBe(0);
    await ctx.owner.db
      .update(webhookDeliveries)
      .set({ attempts: 1, nextAttemptAt: new Date(Date.now() - 5 * MINUTE) });
    expect(await sweep(deps)).toBe(1);
    const [delivery] = await deliveries();
    expect(jobs.jobs).toEqual([
      {
        name: 'webhook-send',
        data: { tenantId: s.tenantId, deliveryId: delivery!.id },
        options: { singletonKey: delivery!.id },
      },
    ]);

    // The worker died during the last attempt: it is not repeated forever.
    await ctx.owner.db.update(webhookDeliveries).set({ attempts: 6 });
    const post = answers(200);
    const last = worker(post);
    await deliverWebhook(last.deps, { tenantId: s.tenantId, deliveryId: delivery!.id });
    expect(post).not.toHaveBeenCalled();
    expect(last.mails).toHaveLength(1);
    expect((await deliveries())[0]).toMatchObject({ status: 'failed', attempts: 6 });
  });

  it('cancels queued deliveries when the lead is anonymized or the webhook is off', async () => {
    const s = await setup();
    await submit(s.hamburg.id);
    const [first] = await deliveries();
    const client = api(ctx, await login(ctx, 'jonas@weber.example'));
    expect((await client.delete(`/leads/${first!.leadId}`)).status).toBeLessThan(300);
    expect((await deliveries())[0]).toMatchObject({ status: 'cancelled' });

    await submit(s.hamburg.id);
    const second = (await deliveries()).find((d) => d.id !== first!.id)!;
    await client.patch(`/webhooks/${s.hook.id}`).send({ active: false });
    const post = answers(200);
    const { deps } = worker(post);
    for (const { id } of [first!, second]) {
      await deliverWebhook(deps, { tenantId: s.tenantId, deliveryId: id });
    }
    expect(post).not.toHaveBeenCalled();
    expect((await deliveries()).map((d) => d.status)).toEqual(['cancelled', 'cancelled']);
  });

  it('does not retry a blocked address', async () => {
    const s = await setup();
    await submit(s.hamburg.id);
    const [delivery] = await deliveries();
    const { deps, jobs } = worker(async () => {
      throw new BlockedAddressError('Address is not public');
    });
    await deliverWebhook(deps, { tenantId: s.tenantId, deliveryId: delivery!.id });
    expect((await deliveries())[0]).toMatchObject({
      status: 'failed',
      attempts: 1,
      lastError: 'blocked_address',
    });
    expect(jobs.jobs).toEqual([]);
  });

  it('tells the owner once per outage that requests are not delivered', async () => {
    const s = await setup();
    await createMember(ctx, s.weber, 'tobias@weber.example', 'marketing');
    const blocked: WebhookPost = async () => {
      throw new BlockedAddressError('Address is not public');
    };
    const { deps, clock, mails } = worker(blocked);
    const fail = async () => {
      await submit(s.hamburg.id);
      const next = (await deliveries()).find((d) => d.status === 'queued')!;
      await deliverWebhook(deps, { tenantId: s.tenantId, deliveryId: next.id });
    };
    await fail();
    expect(mails.map((m) => m.to)).toEqual(['jonas@weber.example']);
    expect(mails[0]!.subject).toContain('CRM');
    expect(mails[0]!.text).toContain(`/settings/forms/${s.form.id}`);
    expect(mails[0]!.text).not.toContain('secret-path');
    expect(mails[0]!.text).not.toContain('Anna');

    clock.now = new Date(clock.now.getTime() + 60 * MINUTE);
    await fail();
    expect(mails).toHaveLength(1);
    clock.now = new Date(clock.now.getTime() + 25 * 60 * MINUTE);
    await fail();
    expect(mails).toHaveLength(2);
  });

  it('sends no email for a failed test or an attempt that is repeated', async () => {
    const s = await setup();
    const client = api(ctx, await login(ctx, 'jonas@weber.example'));
    const { deliveryId } = (await client.post(`/webhooks/${s.hook.id}/test`)).body;
    const test = worker(async () => {
      throw new BlockedAddressError('Address is not public');
    });
    await deliverWebhook(test.deps, { tenantId: s.tenantId, deliveryId });
    expect((await deliveries())[0]).toMatchObject({ status: 'failed' });

    await submit(s.hamburg.id);
    const next = (await deliveries()).find((d) => d.status === 'queued')!;
    const first = worker(answers(500));
    await deliverWebhook(first.deps, { tenantId: s.tenantId, deliveryId: next.id });
    expect([...test.mails, ...first.mails]).toEqual([]);
  });

  it('sends fictional data for a test', async () => {
    const s = await setup();
    const client = api(ctx, await login(ctx, 'jonas@weber.example'));
    await client.patch(`/webhooks/${s.hook.id}`).send({ active: false });
    const { deliveryId } = (await client.post(`/webhooks/${s.hook.id}/test`)).body;
    const post = answers(200);
    await deliverWebhook(worker(post).deps, { tenantId: s.tenantId, deliveryId });
    const body = JSON.parse(post.mock.calls[0]![1]);
    expect(body).toMatchObject({ type: 'test', form: { id: s.form.id } });
    expect(body.lead.answers).toEqual([
      expect.objectContaining({ fieldId: question.id, label: 'Budget in Euro' }),
    ]);
    expect((await deliveries())[0]).toMatchObject({ status: 'sent', leadId: null });
  });

  it('never logs the body, the URL path or the secret', async () => {
    const s = await setup();
    await submit(s.hamburg.id);
    const [delivery] = await deliveries();
    const { deps, lines } = worker(async () => {
      throw new WebhookTimeoutError(`${HOOK.url} timed out`);
    });
    await deliverWebhook(deps, { tenantId: s.tenantId, deliveryId: delivery!.id });
    expect((await deliveries())[0]!.lastError).toBe('timeout');
    const log = lines.join('');
    expect(log).toContain(delivery!.id);
    for (const secret of ['secret-path', 'Anna', 'anna.schmidt', 'whsec_']) {
      expect(log).not.toContain(secret);
    }
  });

  it('deletes finished deliveries after 30 days', async () => {
    const s = await setup();
    await submit(s.hamburg.id);
    await submit(s.hamburg.id);
    const [old, open] = await deliveries();
    const longAgo = new Date(Date.now() - 31 * 24 * 60 * MINUTE);
    await ctx.owner.db
      .update(webhookDeliveries)
      .set({ status: 'sent', createdAt: longAgo, finishedAt: longAgo })
      .where(eq(webhookDeliveries.id, old!.id));
    expect(await purgeWebhookDeliveries(ctx.owner.db)).toBe(1);
    expect((await deliveries()).map((d) => d.id)).toEqual([open!.id]);
  });
});
