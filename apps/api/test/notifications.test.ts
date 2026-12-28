import { and, asc, eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { expect, it } from 'vitest';

import { withContext } from '../src/db/client.js';
import { leadEvents, leads, locations, notifications, users } from '../src/db/schema.js';
import {
  dispatchLead,
  escalateLead,
  MAX_SEND_ATTEMPTS,
  sendNotification,
  sweep,
  type WorkerDeps,
} from '../src/jobs/handlers.js';
import { createMemoryQueue } from '../src/jobs/queue.js';
import { createLogger } from '../src/lib/logger.js';
import { createMemoryMailer, type Mailer } from '../src/mail/mailer.js';
import { localParts, zonedTime } from '../src/notify/time.js';
import { createMemorySms } from '../src/sms/provider.js';
import {
  api,
  createLocation,
  createMember,
  createTenant,
  describeDb,
  login,
  ORIGIN,
  useTestContext,
} from './helpers.js';

/** Today at a Berlin wall-clock time, so acknowledge tokens are valid in real time. */
function berlin(hour: number, minute = 0, dayOffset = 0): Date {
  const p = localParts(new Date(), 'Europe/Berlin');
  return zonedTime(p.year, p.month, p.day + dayOffset, hour, minute, 'Europe/Berlin');
}

describeDb('lead notifications and escalation', () => {
  const ctx = useTestContext();

  async function setup(options: { leadContact?: boolean; leadPhone?: boolean } = {}) {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    const hamburg = await createLocation(ctx, weber.tenant.id, 'Hamburg');
    const owner = await createMember(ctx, weber, 'jonas@weber.example', 'owner');
    const lead = await createMember(ctx, weber, 'lars@weber.example', 'store_lead', [hamburg.id]);
    const backup = await createMember(ctx, weber, 'miriam@weber.example', 'manager');
    await ctx.owner.db
      .update(users)
      .set({ phone: '+491701111111' })
      .where(eq(users.id, backup.user.id));
    if (options.leadPhone !== false) {
      await ctx.owner.db
        .update(users)
        .set({ phone: '+491702222222' })
        .where(eq(users.id, lead.user.id));
    }
    await ctx.owner.db
      .update(locations)
      .set({
        street: 'Musterstraße 1',
        postalCode: '20095',
        leadContactMembershipId: options.leadContact === false ? null : lead.membership.id,
        backupContactMembershipId: backup.membership.id,
        escalationMinutes: 15,
      })
      .where(eq(locations.id, hamburg.id));
    const [customer] = await ctx.owner.db
      .insert(leads)
      .values({
        tenantId: weber.tenant.id,
        locationId: hamburg.id,
        name: 'Anna Schmidt',
        email: 'anna@example.com',
        phone: '+493012345678',
        preferredDate: '2099-01-15',
        timeWindow: 'afternoon',
        interest: 'Küche',
        channel: 'google',
        channelType: 'paid',
      })
      .returning();
    return { weber, hamburg, owner, lead, backup, customer: customer! };
  }

  function worker(now: () => Date, mailer: Mailer = createMemoryMailer()) {
    const jobs = createMemoryQueue();
    const sms = createMemorySms();
    const deps: WorkerDeps = {
      env: ctx.env,
      db: ctx.appDb.db,
      mailer,
      sms,
      jobs,
      postWebhook: async () => ({ status: 200 }),
      logger: createLogger({ level: 'silent' }),
      now,
    };
    return { deps, jobs, sms, mailer };
  }

  const rows = (leadId: string) =>
    ctx.owner.db
      .select()
      .from(notifications)
      .where(eq(notifications.leadId, leadId))
      .orderBy(
        asc(notifications.kind),
        asc(notifications.channel),
        asc(notifications.recipientAddress),
      );

  const leadRow = async (id: string) =>
    (await ctx.owner.db.select().from(leads).where(eq(leads.id, id)))[0]!;

  async function sendAll(deps: WorkerDeps, jobs: ReturnType<typeof createMemoryQueue>) {
    for (const job of jobs.jobs.filter((j) => j.name === 'notification-send')) {
      await sendNotification(deps, job.data as { tenantId: string; notificationId: string });
    }
  }

  it('queues one send per notification and the escalation', async () => {
    const s = await setup();
    const { deps, jobs } = worker(() => berlin(10));
    await dispatchLead(deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });
    expect(jobs.jobs.map((j) => j.name).sort()).toEqual([
      'lead-escalate',
      'notification-send',
      'notification-send',
      'notification-send',
    ]);
  });

  it('sends no calendar file for an exact time, which only the branch can confirm', async () => {
    const s = await setup();
    await ctx.owner.db.update(leads).set({ timeWindow: null, preferredTime: '15:00' });
    const { deps, jobs, mailer } = worker(() => berlin(10));
    await dispatchLead(deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });
    await sendAll(deps, jobs);
    const messages = (mailer as ReturnType<typeof createMemoryMailer>).messages;
    const customer = messages.find((m) => m.to === 'anna@example.com')!;
    expect(customer.attachments).toBeUndefined();
    expect(customer.text).toContain('15.01.2099, 15:00 Uhr');
  });

  it('notifies the lead contact by email and SMS and confirms to the customer', async () => {
    const s = await setup();
    const now = berlin(10);
    const { deps, jobs, sms, mailer } = worker(() => now);
    await dispatchLead(deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });

    expect((await rows(s.customer.id)).map((n) => [n.kind, n.channel, n.recipientAddress])).toEqual(
      [
        ['customer_confirmation', 'email', 'anna@example.com'],
        ['new_lead', 'email', 'lars@weber.example'],
        ['new_lead', 'sms', '+491702222222'],
      ],
    );
    const lead = await leadRow(s.customer.id);
    expect(lead.dispatchedAt?.getTime()).toBe(now.getTime());
    expect(lead.escalationDueAt?.getTime()).toBe(now.getTime() + 15 * 60_000);
    const escalate = jobs.jobs.find((j) => j.name === 'lead-escalate')!;
    expect(escalate.options.startAfter?.getTime()).toBe(now.getTime() + 15 * 60_000);

    // A second dispatch (retry, sweep) changes nothing.
    await dispatchLead(deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });
    expect(await rows(s.customer.id)).toHaveLength(3);

    await sendAll(deps, jobs);
    const messages = (mailer as ReturnType<typeof createMemoryMailer>).messages;
    const staff = messages.find((m) => m.to === 'lars@weber.example')!;
    expect(staff.subject).toBe('Neue Anfrage für Hamburg: Anna Schmidt');
    expect(staff.text).toMatch(new RegExp(`${ORIGIN}/ack\\?token=[\\w-]{43}`));
    const customer = messages.find((m) => m.to === 'anna@example.com')!;
    expect(customer.attachments?.[0]?.content).toContain('STATUS:TENTATIVE');
    expect(customer.attachments?.[0]?.content).toContain('DTSTART:20990115T130000Z');
    expect(sms.messages).toEqual([
      {
        to: '+491702222222',
        text: expect.stringMatching(
          /^Neue Anfrage für Küchenstudio Weber Hamburg\. Bitte bestätigen: /,
        ),
      },
    ]);
    const sent = await rows(s.customer.id);
    expect(sent.every((n) => n.status === 'sent' && n.attempts === 1)).toBe(true);
    expect(sent.filter((n) => n.ackTokenHash !== null)).toHaveLength(2);

    const events = await ctx.owner.db
      .select({ type: leadEvents.type })
      .from(leadEvents)
      .where(eq(leadEvents.leadId, s.customer.id));
    expect(events.filter((e) => e.type === 'notification_sent')).toHaveLength(3);
  });

  it('holds SMS and the escalation timer until 08:00 for requests at night', async () => {
    const s = await setup();
    const night = berlin(23, 10);
    const { deps, jobs, sms } = worker(() => night);
    await dispatchLead(deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });

    const morning = berlin(8, 0, 1);
    const smsRow = (await rows(s.customer.id)).find((n) => n.channel === 'sms')!;
    expect(smsRow.scheduledFor.getTime()).toBe(morning.getTime());
    expect((await leadRow(s.customer.id)).escalationDueAt?.getTime()).toBe(
      morning.getTime() + 15 * 60_000,
    );

    // Emails go out at once; the SMS job runs only at 08:00.
    await sendAll(deps, jobs);
    expect(sms.messages).toHaveLength(0);
    expect((await rows(s.customer.id)).find((n) => n.channel === 'sms')!.status).toBe('queued');
  });

  it('acknowledges through the public link and stops the escalation', async () => {
    const s = await setup();
    const now = berlin(10);
    const mailer = createMemoryMailer();
    const { deps, jobs } = worker(() => now, mailer);
    await dispatchLead(deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });
    await sendAll(deps, jobs);
    const token = /token=([\w-]+)/.exec(
      mailer.messages.find((m) => m.to === 'lars@weber.example')!.text,
    )![1]!;

    const lookup = await request(ctx.app).post('/ack/lookup').send({ token });
    expect(lookup.status).toBe(200);
    expect(lookup.body).toMatchObject({
      tenantName: 'Küchenstudio Weber',
      locationName: 'Hamburg',
      acknowledged: null,
    });
    expect(JSON.stringify(lookup.body)).not.toMatch(/Anna|anna@|\+4930/);
    // Looking up does not acknowledge.
    expect((await leadRow(s.customer.id)).acknowledgedAt).toBeNull();

    const ack = await request(ctx.app).post('/ack').set('Origin', ORIGIN).send({ token });
    expect(ack.status).toBe(200);
    expect(ack.body.acknowledged.by).toBe('lars');
    const lead = await leadRow(s.customer.id);
    expect(lead.acknowledgedByUserId).toBe(s.lead.user.id);

    // A second acknowledgement keeps the first one.
    const again = await request(ctx.app).post('/ack').set('Origin', ORIGIN).send({ token });
    expect(again.body.acknowledged.at).toBe(ack.body.acknowledged.at);

    const later = worker(() => new Date(now.getTime() + 20 * 60_000));
    await escalateLead(later.deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });
    expect((await leadRow(s.customer.id)).escalatedAt).toBeNull();
    expect((await rows(s.customer.id)).filter((n) => n.kind === 'escalation')).toHaveLength(0);

    expect(
      (
        await request(ctx.app)
          .post('/ack')
          .send({ token: 'x'.repeat(43) })
      ).status,
    ).toBe(404);
  });

  it('cancels staff messages held for the night once the lead is acknowledged', async () => {
    const s = await setup();
    const night = berlin(23, 10);
    const { deps, jobs } = worker(() => night);
    await dispatchLead(deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });
    await ctx.owner.db
      .update(leads)
      .set({ acknowledgedAt: night })
      .where(eq(leads.id, s.customer.id));
    const morning = worker(() => berlin(8, 0, 1));
    await sendAll(morning.deps, jobs);
    expect(morning.sms.messages).toHaveLength(0);
    expect((await rows(s.customer.id)).find((n) => n.channel === 'sms')!.status).toBe('cancelled');
  });

  it('escalates to the backup contact and the owners when nobody acknowledged', async () => {
    const s = await setup();
    const now = berlin(10);
    const first = worker(() => now);
    await dispatchLead(first.deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });

    // Too early: nothing happens.
    const early = worker(() => new Date(now.getTime() + 5 * 60_000));
    await escalateLead(early.deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });
    expect((await leadRow(s.customer.id)).escalatedAt).toBeNull();

    const due = worker(() => new Date(now.getTime() + 15 * 60_000));
    await escalateLead(due.deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });
    await escalateLead(due.deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });
    expect((await leadRow(s.customer.id)).escalatedAt).not.toBeNull();
    const escalation = (await rows(s.customer.id)).filter((n) => n.kind === 'escalation');
    expect(escalation.map((n) => [n.channel, n.recipientAddress])).toEqual([
      ['email', 'jonas@weber.example'],
      ['email', 'miriam@weber.example'],
      ['sms', '+491701111111'],
    ]);

    await sendAll(due.deps, due.jobs);
    const mail = (due.mailer as ReturnType<typeof createMemoryMailer>).messages[0]!;
    expect(mail.subject).toBe('Unbestätigt: Anfrage für Hamburg von Anna Schmidt');
    expect(due.sms.messages[0]!.text).toMatch(/seit 15 Min\. unbestätigt/);
  });

  it('notifies backup and owners at once when the branch has no lead contact', async () => {
    const s = await setup({ leadContact: false });
    const { deps, jobs } = worker(() => berlin(10));
    await dispatchLead(deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });
    const staff = (await rows(s.customer.id)).filter((n) => n.kind === 'new_lead');
    expect(staff.map((n) => n.recipientAddress)).toEqual([
      'jonas@weber.example',
      'miriam@weber.example',
      '+491701111111',
    ]);
    expect((await leadRow(s.customer.id)).escalationDueAt).toBeNull();
    expect(jobs.jobs.some((j) => j.name === 'lead-escalate')).toBe(false);
  });

  it('retries failed deliveries and gives up after the last attempt', async () => {
    const s = await setup({ leadPhone: false });
    const failing: Mailer = {
      async send() {
        throw new Error('SMTP unavailable');
      },
    };
    const { deps, jobs } = worker(() => berlin(10), failing);
    await dispatchLead(deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });
    const job = jobs.jobs.find((j) => j.name === 'notification-send')!;
    const data = job.data as { tenantId: string; notificationId: string };

    for (let attempt = 1; attempt < MAX_SEND_ATTEMPTS; attempt++) {
      await expect(sendNotification(deps, data)).rejects.toThrow('SMTP unavailable');
    }
    // The last attempt marks the notification as failed instead of throwing.
    await sendNotification(deps, data);
    const [row] = await ctx.owner.db
      .select()
      .from(notifications)
      .where(eq(notifications.id, data.notificationId));
    expect(row).toMatchObject({
      status: 'failed',
      attempts: MAX_SEND_ATTEMPTS,
      lastError: 'SMTP unavailable',
    });
    const failed = await ctx.owner.db
      .select()
      .from(leadEvents)
      .where(and(eq(leadEvents.leadId, s.customer.id), eq(leadEvents.type, 'notification_failed')));
    expect(failed).toHaveLength(1);
  });

  it('sweeps leads whose dispatch was never queued', async () => {
    const s = await setup();
    await ctx.owner.db
      .update(leads)
      .set({ createdAt: sql`now() - interval '10 minutes'` })
      .where(eq(leads.id, s.customer.id));
    const { deps, jobs } = worker(() => new Date());
    expect(await sweep(deps)).toBe(1);
    expect(jobs.jobs).toEqual([
      {
        name: 'lead-dispatch',
        data: { tenantId: s.weber.tenant.id, leadId: s.customer.id },
        options: { singletonKey: s.customer.id },
      },
    ]);
  });

  it('keeps notifications inside their tenant', async () => {
    const s = await setup();
    const { deps } = worker(() => berlin(10));
    await dispatchLead(deps, { tenantId: s.weber.tenant.id, leadId: s.customer.id });
    const other = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    const visible = (tenantId: string) =>
      withContext(ctx.appDb.db, { tenantId }, (tx) => tx.select().from(notifications));
    expect(await visible(s.weber.tenant.id)).toHaveLength(3);
    expect(await visible(other.tenant.id)).toHaveLength(0);
    // The runtime role cannot delete notifications.
    await expect(
      withContext(ctx.appDb.db, { tenantId: s.weber.tenant.id }, (tx) => tx.delete(notifications)),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
  });
});

describeDb('profile', () => {
  const ctx = useTestContext();

  it('stores the mobile number in E.164 and shows who has one', async () => {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    await createMember(ctx, weber, 'jonas@weber.example', 'owner');
    const cookie = await login(ctx, 'jonas@weber.example');

    const invalid = await api(ctx, cookie).patch('/auth/me').send({ phone: '123' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.details[0].path).toBe('phone');

    const saved = await api(ctx, cookie)
      .patch('/auth/me')
      .send({ name: 'Jonas Weber', phone: '0170 1234567' });
    expect(saved.status).toBe(200);
    expect(saved.body.user).toMatchObject({ name: 'Jonas Weber', phone: '+491701234567' });

    const members = await api(ctx, cookie).get('/members');
    expect(members.body.members[0].hasPhone).toBe(true);

    const removed = await api(ctx, cookie).patch('/auth/me').send({ phone: null });
    expect(removed.body.user.phone).toBeNull();
  });
});
