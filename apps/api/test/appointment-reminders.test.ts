import { and, eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { expect, it } from 'vitest';

import { appointments, leads, locations, notifications, roles } from '../src/db/schema.js';
import { queueReminders, sendNotification, type WorkerDeps } from '../src/jobs/handlers.js';
import { createMemoryQueue } from '../src/jobs/queue.js';
import { today } from '../src/leads/follow-ups.js';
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
  ORIGIN,
  useTestContext,
} from './helpers.js';

const HOUR = 3_600_000;
/** Runs far in the future, so "now" of the worker can move freely before the appointment. */
const START = Date.now() + 20 * 24 * HOUR;

describeDb('appointment reminders and customer links', () => {
  const ctx = useTestContext();

  async function setup(reminderHours = [48, 2]) {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    const hamburg = await createLocation(ctx, weber.tenant.id, 'Hamburg');
    await createMember(ctx, weber, 'jonas@weber.example', 'owner');
    const lars = await createMember(ctx, weber, 'lars@weber.example', 'store_lead', [hamburg.id]);
    await ctx.owner.db
      .update(locations)
      .set({ leadContactMembershipId: lars.membership.id })
      .where(eq(locations.id, hamburg.id));
    const [lead] = await ctx.owner.db
      .insert(leads)
      .values({
        tenantId: weber.tenant.id,
        locationId: hamburg.id,
        name: 'Anna Schmidt',
        email: 'anna@example.com',
        phone: '+4940123456',
        channel: 'google',
        channelType: 'paid',
        // Acknowledged: the messages about the appointment must still be sent.
        acknowledgedAt: new Date(),
      })
      .returning();
    const cookie = await login(ctx, 'jonas@weber.example');
    const owner = api(ctx, cookie);
    await owner.patch(`/locations/${hamburg.id}`).send({ reminderHours }).expect(200);

    const jobs = createMemoryQueue();
    const mailer = createMemoryMailer();
    // A little ahead of the clock, so messages stored in the test are due.
    let at = new Date(Date.now() + 60_000);
    const deps: WorkerDeps = {
      env: ctx.env,
      db: ctx.appDb.db,
      mailer,
      sms: createMemorySms(),
      jobs,
      postWebhook: async () => ({ status: 200 }),
      logger: createLogger({ level: 'silent' }),
      now: () => at,
    };
    const queued = () =>
      ctx.owner.db.select().from(notifications).where(eq(notifications.status, 'queued'));
    /** Sends everything that is waiting and returns the new emails. */
    const deliver = async () => {
      const before = mailer.messages.length;
      for (const n of await queued()) {
        await sendNotification(deps, { tenantId: n.tenantId, notificationId: n.id });
      }
      return mailer.messages.slice(before);
    };
    /** The worker's minute sweep, some hours before the appointment. */
    const sweepAt = async (hoursBefore: number, start = START) => {
      at = new Date(start - hoursBefore * HOUR);
      await queueReminders(deps);
      return deliver();
    };
    const book = async (notifyCustomer = true) => {
      const res = await owner.post('/appointments').send({
        leadId: lead!.id,
        locationId: hamburg.id,
        startsAt: new Date(START).toISOString(),
        endsAt: new Date(START + HOUR).toISOString(),
        notifyCustomer,
      });
      expect(res.status).toBe(201);
      return res.body.appointment.id as string;
    };
    const link = (path: string, body: object) =>
      request(ctx.app)
        .post(`/appointment-link/${path}`)
        .set('Origin', ORIGIN)
        .send({ startsAt: new Date(START).toISOString(), ...body });
    return { weber, hamburg, lead: lead!, owner, deliver, sweepAt, book, link };
  }

  const tokenIn = (mail: { text: string }) => /\/termin\?token=([\w-]+)/.exec(mail.text)![1]!;
  const stored = async (id: string) =>
    (await ctx.owner.db.select().from(appointments).where(eq(appointments.id, id)))[0]!;

  it('reminds at each time of the branch, once, and again after a move', async () => {
    const s = await setup();
    const id = await s.book();
    await s.deliver();

    expect(await s.sweepAt(49)).toEqual([]);
    const [first, ...more] = await s.sweepAt(48);
    expect(more).toEqual([]);
    expect(first!.to).toBe('anna@example.com');
    expect(first!.subject).toMatch(/^Erinnerung: Ihr Termin bei Küchenstudio Weber/);
    expect(first!.attachments).toHaveLength(1);
    expect(await s.sweepAt(47.9)).toEqual([]);
    expect(await s.sweepAt(2)).toHaveLength(1);
    expect(await s.sweepAt(1.9)).toEqual([]);

    // Moved by five days: both reminders again, for the new time.
    const moved = START + 5 * 24 * HOUR;
    await s.owner
      .patch(`/appointments/${id}`)
      .send({
        startsAt: new Date(moved).toISOString(),
        endsAt: new Date(moved + HOUR).toISOString(),
        notifyCustomer: false,
      })
      .expect(200);
    expect(await s.sweepAt(48, moved)).toHaveLength(1);
    await s.owner.patch(`/appointments/${id}`).send({ status: 'cancelled', notifyCustomer: false });
    expect(await s.sweepAt(2, moved)).toEqual([]);
  });

  it('skips reminders that are late, switched off or for customers who were never told', async () => {
    const s = await setup();
    const id = await s.book(false);
    expect(await s.sweepAt(48)).toEqual([]);

    await s.owner.patch(`/appointments/${id}`).send({ status: 'cancelled', notifyCustomer: false });
    const latest = await s.book();
    await s.deliver();
    // The worker was down: two hours late is too late.
    expect(await s.sweepAt(46)).toEqual([]);
    await s.owner.patch(`/locations/${s.hamburg.id}`).send({ reminderHours: [] }).expect(200);
    expect(await s.sweepAt(2)).toEqual([]);
    // A new setting applies to appointments that are already booked.
    // A new time counts from now on; saving the same one changes nothing.
    const from = async () => (await stored(latest)).remindersFrom.getTime();
    const before = await from();
    await s.owner.patch(`/locations/${s.hamburg.id}`).send({ reminderHours: [] }).expect(200);
    expect(await from()).toBe(before);
    await s.owner
      .patch(`/locations/${s.hamburg.id}`)
      .send({ reminderHours: [1] })
      .expect(200);
    expect(await from()).toBeGreaterThan(before);
    expect(await s.sweepAt(1)).toHaveLength(1);
  });

  it('validates the reminder times', async () => {
    const s = await setup();
    const patch = (reminderHours: number[]) =>
      s.owner.patch(`/locations/${s.hamburg.id}`).send({ reminderHours });
    expect((await patch([2, 24, 2])).body.location.reminderHours).toEqual([24, 2]);
    for (const wrong of [[0], [337], [1.5], [1, 2, 3, 4]]) {
      expect((await patch(wrong)).status).toBe(400);
    }
  });

  it('lets the customer cancel with the link and tells the branch', async () => {
    const s = await setup();
    const id = await s.book();
    const [mail] = await s.deliver();
    const token = tokenIn(mail!);

    const seen = await s.link('lookup', { token }).expect(200);
    expect(seen.body).toMatchObject({
      tenantName: 'Küchenstudio Weber',
      locationName: 'Hamburg',
      cancelled: false,
      wish: null,
    });
    expect(JSON.stringify(seen.body)).not.toMatch(/Anna|example\.com|4940/);
    expect((await stored(id)).status).toBe('scheduled');
    // A customer link acknowledges nothing.
    const ack = await request(ctx.app).post('/ack').set('Origin', ORIGIN).send({ token });
    expect(ack.status).toBe(404);

    expect((await s.link('cancel', { token }).expect(200)).body.cancelled).toBe(true);
    await s.link('cancel', { token }).expect(200);
    expect(await stored(id)).toMatchObject({ status: 'cancelled', sequence: 1 });
    const sent = await s.deliver();
    expect(sent.map((m) => m.to).sort()).toEqual(['anna@example.com', 'lars@weber.example']);
    const staff = sent.find((m) => m.to === 'lars@weber.example')!;
    expect(staff.subject).toContain('Termin abgesagt: Anna Schmidt');
    expect(staff.text).toContain(`/leads?lead=${s.lead.id}`);

    const detail = (await s.owner.get(`/leads/${s.lead.id}`)).body;
    expect(detail.lead.status).toBe('appointment');
    expect(detail.events).toContainEqual(
      expect.objectContaining({
        type: 'appointment_cancelled',
        actorName: null,
        data: expect.objectContaining({ byCustomer: true }),
      }),
    );
    await s.link('reschedule', { token, day: today() }).expect(409);

    // A dialog that was still open must not move or complete it.
    const late = {
      startsAt: new Date(START + HOUR).toISOString(),
      endsAt: new Date(START + 2 * HOUR).toISOString(),
    };
    for (const body of [late, { status: 'completed' }]) {
      const res = await s.owner.patch(`/appointments/${id}`).send(body).expect(409);
      expect(res.body.error.code).toBe('appointment_cancelled');
    }
  });

  it('passes on the wish for another time until the branch moves the appointment', async () => {
    const s = await setup();
    const id = await s.book();
    const token = tokenIn((await s.deliver())[0]!);
    const wish = { token, day: '2099-03-01', timeWindow: 'morning', message: ' Bitte früh ' };

    await s.link('reschedule', { ...wish, day: '2020-01-01' }).expect(400);
    const res = await s.link('reschedule', wish).expect(200);
    expect(res.body.wish).toEqual({ day: '2099-03-01', timeWindow: 'morning' });
    await s.link('reschedule', wish).expect(200);
    const sent = await s.deliver();
    expect(sent.map((m) => m.to)).toEqual(['lars@weber.example']);
    expect(sent[0]!.text).toContain('Bitte früh');

    // Without access to personal data the message stays hidden, also in answers to changes.
    await ctx.owner.db
      .update(roles)
      .set({ piiAccess: false })
      .where(eq(roles.id, s.weber.roles.store_lead.id));
    const lars = api(ctx, await login(ctx, 'lars@weber.example'));
    const noted = await lars.patch(`/appointments/${id}`).send({ note: 'Ruft an' }).expect(200);
    expect(noted.body.appointment).toMatchObject({
      rescheduleDay: '2099-03-01',
      rescheduleMessage: null,
    });

    const lead = async () => (await s.owner.get(`/leads/${s.lead.id}`)).body.appointments[0];
    expect(await lead()).toMatchObject({
      status: 'scheduled',
      rescheduleDay: '2099-03-01',
      rescheduleMessage: 'Bitte früh',
    });
    await s.owner.patch(`/appointments/${id}`).send({ rescheduleHandled: true }).expect(200);
    expect(await lead()).toMatchObject({ rescheduleRequestedAt: null, rescheduleMessage: null });

    await s.link('reschedule', wish).expect(200);
    await s.owner
      .patch(`/appointments/${id}`)
      .send({
        startsAt: new Date(START + HOUR).toISOString(),
        endsAt: new Date(START + 2 * HOUR).toISOString(),
      })
      .expect(200);
    expect((await lead()).rescheduleRequestedAt).toBeNull();
    // Only the customer hears about the move; the branch's message is outdated.
    expect((await s.deliver()).map((m) => m.to)).toEqual(['anna@example.com']);
    // The first link still works, but only for the time that is shown now.
    await s.link('lookup', { token }).expect(200);
    expect((await s.link('cancel', { token }).expect(409)).body.error.code).toBe(
      'appointment_moved',
    );
  });

  it('sends one email for wishes in a row and stops a flood', async () => {
    const s = await setup();
    await s.book();
    const token = tokenIn((await s.deliver())[0]!);
    for (let i = 1; i <= 10; i += 1) {
      await s.link('reschedule', { token, day: `2099-03-${10 + i}` }).expect(200);
    }
    await s.link('reschedule', { token, day: '2099-04-01' }).expect(429);
    const sent = await s.deliver();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain('20.03.2099');
  });

  it('leaves nothing behind when the request is erased while the customer answers', async () => {
    const s = await setup();
    const id = await s.book();
    const token = tokenIn((await s.deliver())[0]!);
    const [erased, answered] = await Promise.all([
      s.owner.delete(`/leads/${s.lead.id}`),
      s.link('reschedule', { token, day: '2099-03-01', message: 'geheim' }),
    ]);
    expect(erased.status).toBe(204);
    expect([200, 404]).toContain(answered.status);
    expect(await stored(id)).toMatchObject({
      rescheduleRequestedAt: null,
      rescheduleMessage: null,
    });
  });

  it('creates a reminder once when two workers look at the same time', async () => {
    const s = await setup();
    await s.book();
    await s.deliver();
    const due = new Date(START - 48 * HOUR + 60_000).toISOString();
    const claim = () =>
      ctx.appDb.db.execute(
        sql`select id from queue_appointment_reminders(${due}::timestamptz, 200)`,
      );
    const results = await Promise.all([claim(), claim(), claim()]);
    expect(results.flatMap((r) => r.rows)).toHaveLength(1);
  });

  it('ends the link with the appointment and with the erasure of the request', async () => {
    const s = await setup();
    const id = await s.book();
    const token = tokenIn((await s.deliver())[0]!);
    await s.link('lookup', { token: 'x'.repeat(43) }).expect(404);
    await s.link('reschedule', { token, day: '2099-03-01', message: 'geheim' }).expect(200);

    await ctx.owner.db
      .update(appointments)
      .set({ startsAt: new Date(Date.now() - HOUR), endsAt: new Date(Date.now() + HOUR) })
      .where(eq(appointments.id, id));
    await s.link('cancel', { token }).expect(410);
    await ctx.owner.db
      .update(appointments)
      .set({ startsAt: new Date(START), endsAt: new Date(START + HOUR) })
      .where(eq(appointments.id, id));

    await s.owner.delete(`/leads/${s.lead.id}`).expect((r) => {
      if (r.status >= 300) throw new Error(JSON.stringify(r.body));
    });
    await s.link('lookup', { token }).expect(404);
    expect((await stored(id)).rescheduleMessage).toBeNull();
    const links = await ctx.owner.db
      .select({ hash: notifications.ackTokenHash })
      .from(notifications)
      .where(and(eq(notifications.appointmentId, id), eq(notifications.recipientAddress, '')));
    expect(links.every((l) => l.hash === null)).toBe(true);
    expect(await s.sweepAt(48)).toEqual([]);
  });
});
