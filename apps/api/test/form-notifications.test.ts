import { DEFAULT_FORM_FIELDS, EMPTY_FORM_TEXTS } from '@showflow/shared';
import { and, eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { withContext } from '../src/db/client.js';
import {
  auditLogs,
  formRecipients,
  forms,
  leads,
  locations,
  memberships,
  notifications,
  roles,
  userLocationScopes,
  users,
} from '../src/db/schema.js';
import {
  dispatchLead,
  escalateLead,
  sendNotification,
  type WorkerDeps,
} from '../src/jobs/handlers.js';
import { createMemoryQueue } from '../src/jobs/queue.js';
import { createLogger } from '../src/lib/logger.js';
import { createMemoryMailer } from '../src/mail/mailer.js';
import { createMemorySms } from '../src/sms/provider.js';
import {
  api,
  createLocation,
  createMember,
  createTenant,
  describeDb,
  login,
  useTestContext,
} from './helpers.js';

describeDb('form notifications', () => {
  const ctx = useTestContext();

  async function createForm(tenantId: string, name = 'Website') {
    const [form] = await ctx.owner.db
      .insert(forms)
      .values({
        tenantId,
        publicKey: `key-${tenantId}-${name}`,
        name,
        privacyPolicyUrl: 'https://www.weber.example/datenschutz',
        fields: DEFAULT_FORM_FIELDS,
        texts: EMPTY_FORM_TEXTS,
      })
      .returning();
    return form!;
  }

  /** Hamburg has a lead contact and a backup, Berlin has neither. */
  async function setup() {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    const hamburg = await createLocation(ctx, weber.tenant.id, 'Hamburg');
    const berlin = await createLocation(ctx, weber.tenant.id, 'Berlin');
    const jonas = await createMember(ctx, weber, 'jonas@weber.example', 'owner');
    const lars = await createMember(ctx, weber, 'lars@weber.example', 'store_lead', [hamburg.id]);
    const eva = await createMember(ctx, weber, 'eva@weber.example', 'store_lead', [hamburg.id]);
    const tom = await createMember(ctx, weber, 'tom@weber.example', 'manager');
    const miriam = await createMember(ctx, weber, 'miriam@weber.example', 'marketing');
    await ctx.owner.db
      .update(users)
      .set({ phone: '+491702222222' })
      .where(eq(users.id, lars.user.id));
    await ctx.owner.db
      .update(locations)
      .set({
        leadContactMembershipId: lars.membership.id,
        backupContactMembershipId: tom.membership.id,
        escalationMinutes: 15,
      })
      .where(eq(locations.id, hamburg.id));
    const form = await createForm(weber.tenant.id);
    return { weber, hamburg, berlin, jonas, lars, eva, tom, miriam, form };
  }
  type Setup = Awaited<ReturnType<typeof setup>>;

  const choose = (s: Setup, ...membershipIds: string[]) =>
    ctx.owner.db.insert(formRecipients).values(
      membershipIds.map((membershipId) => ({
        tenantId: s.weber.tenant.id,
        formId: s.form.id,
        membershipId,
      })),
    );

  async function createLead(s: Setup, locationId: string) {
    const [lead] = await ctx.owner.db
      .insert(leads)
      .values({
        tenantId: s.weber.tenant.id,
        formId: s.form.id,
        locationId,
        name: 'Anna Schmidt',
        email: 'anna@example.com',
        phone: '+493012345678',
        channel: 'direct',
        channelType: 'direct',
      })
      .returning();
    return { tenantId: s.weber.tenant.id, leadId: lead!.id };
  }

  function worker() {
    const jobs = createMemoryQueue();
    const mailer = createMemoryMailer();
    const deps: WorkerDeps = {
      env: ctx.env,
      db: ctx.appDb.db,
      mailer,
      sms: createMemorySms(),
      jobs,
      postWebhook: async () => ({ status: 200 }),
      logger: createLogger({ level: 'silent' }),
    };
    const sendAll = async () => {
      for (const job of jobs.jobs.filter((j) => j.name === 'notification-send')) {
        await sendNotification(deps, job.data as { tenantId: string; notificationId: string });
      }
    };
    return { deps, sendAll, mailer };
  }

  const copies = async (leadId: string) =>
    (
      await ctx.owner.db
        .select()
        .from(notifications)
        .where(and(eq(notifications.leadId, leadId), eq(notifications.kind, 'new_lead_copy')))
    )
      .map((n) => `${n.recipientAddress} ${n.channel} ${n.status}`)
      .sort();

  it('sends an extra recipient one email without an acknowledge link', async () => {
    const s = await setup();
    // Lars is the lead contact and told anyway.
    await choose(s, s.eva.membership.id, s.lars.membership.id);
    const job = await createLead(s, s.hamburg.id);
    const { deps, sendAll, mailer } = worker();
    await dispatchLead(deps, job);
    await dispatchLead(deps, job);
    expect(await copies(job.leadId)).toEqual(['eva@weber.example email queued']);
    // Someone was faster: the copy is for information and still sent.
    await ctx.owner.db
      .update(leads)
      .set({ acknowledgedAt: new Date() })
      .where(eq(leads.id, job.leadId));
    await sendAll();
    expect(await copies(job.leadId)).toEqual(['eva@weber.example email sent']);
    const mail = mailer.messages.find((m) => m.to === 'eva@weber.example')!;
    expect(mail.text).toContain('Anna Schmidt');
    expect(mail.text).not.toContain('/ack');
    expect(mailer.messages.some((m) => m.to === 'lars@weber.example')).toBe(false);
  });

  it('sends nothing to members who may not see the request', async () => {
    const s = await setup();
    // Eva does not have Berlin, Miriam sees no requests at all, Jonas is told as the owner.
    await choose(
      s,
      s.eva.membership.id,
      s.miriam.membership.id,
      s.jonas.membership.id,
      s.tom.membership.id,
    );
    const job = await createLead(s, s.berlin.id);
    const { deps } = worker();
    await dispatchLead(deps, job);
    expect(await copies(job.leadId)).toEqual(['tom@weber.example email queued']);

    const [blind] = await ctx.owner.db
      .insert(roles)
      .values({
        tenantId: s.weber.tenant.id,
        name: 'Ohne Kontaktdaten',
        permissions: s.weber.roles.manager.permissions,
        piiAccess: false,
      })
      .returning();
    await ctx.owner.db
      .update(memberships)
      .set({ roleId: blind!.id })
      .where(eq(memberships.id, s.tom.membership.id));
    const second = await createLead(s, s.berlin.id);
    await dispatchLead(deps, second);
    expect(await copies(second.leadId)).toEqual([]);
  });

  it('checks the access again when the copy is sent', async () => {
    const s = await setup();
    await choose(s, s.eva.membership.id);
    const job = await createLead(s, s.hamburg.id);
    const { deps, sendAll, mailer } = worker();
    await dispatchLead(deps, job);
    await ctx.owner.db
      .delete(userLocationScopes)
      .where(eq(userLocationScopes.membershipId, s.eva.membership.id));
    await sendAll();
    expect(await copies(job.leadId)).toEqual(['eva@weber.example email cancelled']);
    expect(mailer.messages.some((m) => m.to === 'eva@weber.example')).toBe(false);
  });

  it('does not send a second copy when the request moves to another branch', async () => {
    const s = await setup();
    await choose(s, s.tom.membership.id);
    const job = await createLead(s, s.hamburg.id);
    const { deps, sendAll } = worker();
    await dispatchLead(deps, job);
    await sendAll();
    await ctx.owner.db
      .update(leads)
      .set({ locationId: s.berlin.id, dispatchedAt: null })
      .where(eq(leads.id, job.leadId));
    await dispatchLead(deps, job);
    expect(await copies(job.leadId)).toEqual(['tom@weber.example email sent']);
  });

  it('sends a waiting copy once, for the new branch, when a user moves the request', async () => {
    const s = await setup();
    await choose(s, s.tom.membership.id);
    const job = await createLead(s, s.hamburg.id);
    const { deps, sendAll, mailer } = worker();
    await dispatchLead(deps, job);
    const owner = api(ctx, await login(ctx, 'jonas@weber.example'));
    const moved = await owner.patch(`/leads/${job.leadId}`).send({ locationId: s.berlin.id });
    expect(moved.status).toBe(200);
    await dispatchLead(deps, job);
    await sendAll();
    expect(await copies(job.leadId)).toEqual(['tom@weber.example email sent']);
    const mails = mailer.messages.filter((m) => m.to === 'tom@weber.example');
    expect(mails).toHaveLength(1);
    expect(mails[0]!.text).toContain('Berlin');
    expect(mails[0]!.text).not.toContain('Hamburg');
  });

  it('still escalates to someone who got a copy', async () => {
    const s = await setup();
    await choose(s, s.tom.membership.id);
    const job = await createLead(s, s.hamburg.id);
    const { deps, sendAll, mailer } = worker();
    await dispatchLead(deps, job);
    await ctx.owner.db
      .update(leads)
      .set({ escalationDueAt: new Date(Date.now() - 1000) })
      .where(eq(leads.id, job.leadId));
    await escalateLead(deps, job);
    await sendAll();
    const mails = mailer.messages.filter((m) => m.to === 'tom@weber.example');
    expect(mails.map((m) => m.text.includes('/ack'))).toEqual([false, true]);
  });

  it("writes the customer with the form's own texts", async () => {
    const s = await setup();
    await ctx.owner.db
      .update(forms)
      .set({
        mail: {
          subject: { de: 'Ihre Anfrage bei {company}', en: '' },
          text: { de: 'Filiale {branch} meldet sich {responseTime}.', en: '' },
        },
        thanks: {
          responseTime: { de: 'bis morgen', en: '' },
          showSummary: false,
          redirectUrl: '',
        },
      })
      .where(eq(forms.id, s.form.id));
    const { deps, sendAll, mailer } = worker();
    await dispatchLead(deps, await createLead(s, s.hamburg.id));
    await sendAll();
    const mail = mailer.messages.find((m) => m.to === 'anna@example.com')!;
    expect(mail.subject).toBe('Ihre Anfrage bei Küchenstudio Weber');
    expect(mail.text).toContain('Filiale Hamburg meldet sich bis morgen.');
  });

  it('shows who is told per branch and saves the extra recipients', async () => {
    const s = await setup();
    const marketing = api(ctx, await login(ctx, 'miriam@weber.example'));
    const path = `/forms/${s.form.id}`;
    const before = await marketing.get(`${path}/notifications`);
    expect(before.status).toBe(200);
    expect(before.body.branches).toEqual([
      {
        id: s.berlin.id,
        name: 'Berlin',
        first: ['jonas'],
        sms: false,
        escalationMinutes: expect.any(Number),
        then: [],
      },
      {
        id: s.hamburg.id,
        name: 'Hamburg',
        first: ['lars'],
        sms: true,
        escalationMinutes: 15,
        then: ['tom', 'jonas'],
      },
    ]);
    expect(before.body.recipients).toEqual([]);
    expect(
      before.body.eligible.map((m: { name: string; allBranches: boolean }) => [
        m.name,
        m.allBranches,
      ]),
    ).toEqual([
      ['eva', false],
      ['jonas', true],
      ['lars', false],
      ['tom', true],
    ]);
    expect(JSON.stringify(before.body)).not.toMatch(/@|\+49/);

    const save = (...membershipIds: string[]) =>
      marketing.put(`${path}/recipients`).send({ membershipIds });
    const saved = await save(s.eva.membership.id, s.tom.membership.id);
    expect(saved.status).toBe(200);
    expect(saved.body.recipients).toEqual([s.eva.membership.id, s.tom.membership.id]);
    expect((await save(s.tom.membership.id)).body.recipients).toEqual([s.tom.membership.id]);
    // Unchanged: no audit entry.
    expect((await save(s.tom.membership.id)).status).toBe(200);
    const audit = await ctx.owner.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'form.recipients_updated'));
    expect(audit).toHaveLength(2);

    expect((await save(s.miriam.membership.id)).body.error.code).toBe('invalid_recipient');
    expect((await save(s.tom.membership.id, s.tom.membership.id)).status).toBe(400);

    const copy = await marketing.post(`${path}/copy`);
    const copied = await marketing.get(`/forms/${copy.body.form.id}/notifications`);
    expect(copied.body.recipients).toEqual([s.tom.membership.id]);
  });

  it('keeps recipients inside their tenant and behind the forms permission', async () => {
    const s = await setup();
    const brandt = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    const katrin = await createMember(ctx, brandt, 'katrin@brandt.example', 'owner');
    const brandtForm = await createForm(brandt.tenant.id);
    const owner = api(ctx, await login(ctx, 'jonas@weber.example'));
    const path = `/forms/${s.form.id}`;
    const foreign = await owner
      .put(`${path}/recipients`)
      .send({ membershipIds: [katrin.membership.id] });
    expect(foreign.status).toBe(400);
    expect((await owner.get(`/forms/${brandtForm.id}/notifications`)).status).toBe(404);
    const other = await owner.put(`/forms/${brandtForm.id}/recipients`).send({ membershipIds: [] });
    expect(other.status).toBe(404);

    const storeLead = api(ctx, await login(ctx, 'lars@weber.example'));
    expect((await storeLead.get(`${path}/notifications`)).status).toBe(403);
    expect((await storeLead.put(`${path}/recipients`).send({ membershipIds: [] })).status).toBe(
      403,
    );

    // The database refuses it, too.
    await choose(s, s.tom.membership.id);
    const rows = (tenantId: string) =>
      withContext(ctx.appDb.db, { tenantId }, (tx) => tx.select().from(formRecipients));
    expect(await rows(s.weber.tenant.id)).toHaveLength(1);
    expect(await rows(brandt.tenant.id)).toEqual([]);
    await expect(choose(s, katrin.membership.id)).rejects.toThrow();
    await expect(
      withContext(ctx.appDb.db, { tenantId: brandt.tenant.id }, (tx) =>
        tx.insert(formRecipients).values({
          tenantId: s.weber.tenant.id,
          formId: s.form.id,
          membershipId: s.eva.membership.id,
        }),
      ),
    ).rejects.toThrow();
  });
});
