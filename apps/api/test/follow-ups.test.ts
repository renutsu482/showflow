import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { withContext } from '../src/db/client.js';
import { followUps, leads, roles } from '../src/db/schema.js';
import { queueFollowUpDigests, sendFollowUpDigest } from '../src/jobs/follow-up-digest.js';
import type { WorkerDeps } from '../src/jobs/handlers.js';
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
  useTestContext,
} from './helpers.js';

const DAY = 86_400_000;
const inDays = (days: number) => today(new Date(Date.now() + days * DAY));

describeDb('follow-ups', () => {
  const ctx = useTestContext();

  async function setup() {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    const hamburg = await createLocation(ctx, weber.tenant.id, 'Hamburg');
    const berlin = await createLocation(ctx, weber.tenant.id, 'Berlin');
    const owner = await createMember(ctx, weber, 'jonas@weber.example', 'owner');
    const lars = await createMember(ctx, weber, 'lars@weber.example', 'store_lead', [hamburg.id]);
    const greta = await createMember(ctx, weber, 'greta@weber.example', 'store_lead', [berlin.id]);
    const marketing = await createMember(ctx, weber, 'tobias@weber.example', 'marketing');
    const insert = async (name: string, locationId: string) => {
      const [row] = await ctx.owner.db
        .insert(leads)
        .values({
          tenantId: weber.tenant.id,
          locationId,
          name,
          email: `${name.split(' ')[0]!.toLowerCase()}@example.com`,
          phone: '+4940123456',
          channel: 'google',
          channelType: 'paid',
        })
        .returning();
      return row!;
    };
    const anna = await insert('Anna Schmidt', hamburg.id);
    const ben = await insert('Ben Koch', berlin.id);
    const as = async (email: string) => api(ctx, await login(ctx, email));
    return { weber, hamburg, berlin, owner, lars, greta, marketing, anna, ben, as };
  }

  const stored = async (leadId: string) =>
    ctx.owner.db.select().from(followUps).where(eq(followUps.leadId, leadId));

  it('plans, postpones and finishes a follow-up, one open per request', async () => {
    const s = await setup();
    const lars = await s.as('lars@weber.example');
    const body = { leadId: s.anna.id, dueOn: inDays(3), dueTime: '10:30', note: 'Angebot' };

    const created = await lars.post('/follow-ups').send(body);
    expect(created.status).toBe(201);
    expect(created.body.followUps).toMatchObject([
      { dueOn: inDays(3), dueTime: '10:30', note: 'Angebot', status: 'open', assigneeName: 'lars' },
    ]);
    const second = await lars.post('/follow-ups').send(body);
    expect(second.body.error.code).toBe('follow_up_exists');

    const id = created.body.followUps[0].id as string;
    const past = await lars.patch(`/follow-ups/${id}`).send({ dueOn: inDays(-1) });
    expect(past.body.error.code).toBe('due_in_past');
    await lars
      .patch(`/follow-ups/${id}`)
      .send({ dueOn: inDays(5) })
      .expect(200);
    const done = await lars.patch(`/follow-ups/${id}`).send({ status: 'done' });
    expect(done.body.followUps[0]).toMatchObject({
      status: 'done',
      dueOn: inDays(5),
      note: 'Angebot',
    });
    expect(done.body.events.map((e: { type: string }) => e.type)).toEqual([
      'follow_up_done',
      'follow_up_updated',
      'follow_up_created',
    ]);
    const again = await lars.patch(`/follow-ups/${id}`).send({ status: 'done' });
    expect(again.body.error.code).toBe('follow_up_closed');
    await lars.post('/follow-ups').send(body).expect(201);
  });

  it('keeps two people from opening two follow-ups at once', async () => {
    const s = await setup();
    const owner = await s.as('jonas@weber.example');
    const lars = await s.as('lars@weber.example');
    const body = { leadId: s.anna.id, dueOn: inDays(1) };
    const both = await Promise.all([
      owner.post('/follow-ups').send(body),
      lars.post('/follow-ups').send(body),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('respects branches, roles and who may be responsible', async () => {
    const s = await setup();
    const owner = await s.as('jonas@weber.example');
    const lars = await s.as('lars@weber.example');
    const greta = await s.as('greta@weber.example');

    await lars
      .post('/follow-ups')
      .send({ leadId: s.ben.id, dueOn: inDays(1) })
      .expect(404);
    const choices = await owner.get(`/follow-ups/assignees?leadId=${s.anna.id}`);
    expect(choices.body.assignees.map((a: { name: string }) => a.name)).toEqual(['jonas', 'lars']);
    const wrong = await owner
      .post('/follow-ups')
      .send({ leadId: s.anna.id, dueOn: inDays(1), assigneeUserId: s.greta.user.id });
    expect(wrong.body.error.code).toBe('invalid_assignee');

    const created = await owner
      .post('/follow-ups')
      .send({ leadId: s.anna.id, dueOn: today(), assigneeUserId: s.lars.user.id });
    const id = created.body.followUps[0].id as string;
    expect((await lars.get('/follow-ups')).body.followUps).toMatchObject([
      { name: 'Anna Schmidt' },
    ]);
    expect((await owner.get('/follow-ups')).body.total).toBe(1);
    expect((await owner.get('/follow-ups?assignee=me')).body.total).toBe(0);
    expect((await greta.get('/follow-ups')).body.followUps).toEqual([]);
    await greta.patch(`/follow-ups/${id}`).send({ status: 'done' }).expect(404);
    expect((await lars.get('/follow-ups/due')).body.due).toBe(1);
    expect((await owner.get('/follow-ups/due')).body.due).toBe(0);

    const marketing = await s.as('tobias@weber.example');
    await marketing.get('/follow-ups').expect(403);
    await marketing.post('/follow-ups').send({}).expect(403);

    // Without API filters the database still hides other branches and tenants.
    const rows = (userId: string, tenantId = s.weber.tenant.id) =>
      withContext(ctx.appDb.db, { tenantId, userId }, (tx) => tx.select().from(followUps));
    expect(await rows(s.lars.user.id)).toHaveLength(1);
    expect(await rows(s.greta.user.id)).toHaveLength(0);
    const other = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    const boss = await createMember(ctx, other, 'boss@brandt.example', 'owner');
    expect(await rows(boss.user.id, other.tenant.id)).toHaveLength(0);
  });

  it('counts as nobody when the person may no longer see it', async () => {
    const s = await setup();
    const owner = await s.as('jonas@weber.example');
    const plan = (leadId: string, assigneeUserId: string) =>
      owner.post('/follow-ups').send({ leadId, dueOn: today(), assigneeUserId }).expect(201);
    await plan(s.anna.id, s.lars.user.id);
    await plan(s.ben.id, s.greta.user.id);
    expect((await owner.get('/follow-ups/due')).body.due).toBe(0);
    const list = await owner.get('/follow-ups');
    expect(list.body.assignees.map((a: { name: string }) => a.name)).toEqual(['greta', 'lars']);

    // Lars moves to Berlin, Greta leaves.
    await owner
      .patch(`/members/${s.lars.membership.id}`)
      .send({ locationIds: [s.berlin.id] })
      .expect(204);
    await owner.delete(`/members/${s.greta.membership.id}`).expect(204);
    expect((await owner.get('/follow-ups/due')).body.due).toBe(2);
    const nobody = await owner.get('/follow-ups?assignee=none');
    expect(nobody.body.followUps).toMatchObject([
      { assigneeUserId: null, assigneeName: null },
      { assigneeUserId: null, assigneeName: null },
    ]);
    expect(nobody.body.assignees).toEqual([]);
    const detail = await owner.get(`/leads/${s.anna.id}`);
    expect(detail.body.followUps[0]).toMatchObject({ assigneeName: null, status: 'open' });

    // The request follows Lars: he is responsible again.
    await owner.patch(`/leads/${s.anna.id}`).send({ locationId: s.berlin.id }).expect(200);
    const his = await owner.get(`/follow-ups?assignee=${s.lars.user.id}`);
    expect(his.body.followUps).toMatchObject([{ name: 'Anna Schmidt', assigneeName: 'lars' }]);
  });

  it('comes back when a sale is undone, but not once it was done', async () => {
    const s = await setup();
    const owner = await s.as('jonas@weber.example');
    const planned = await owner
      .post('/follow-ups')
      .send({ leadId: s.anna.id, dueOn: inDays(2) })
      .expect(201);
    const imported = await owner.post('/sales/imports').send({
      fileName: 'falsch.csv',
      rows: [{ orderNo: 'A-1', email: 'anna@example.com', amountCents: 100000, soldOn: today() }],
    });
    expect(imported.status).toBe(201);
    expect((await stored(s.anna.id))[0]!.status).toBe('cancelled');
    await owner.post(`/sales/imports/${imported.body.import.id}/undo`).expect((r) => {
      if (r.status >= 300) throw new Error(JSON.stringify(r.body));
    });
    expect((await stored(s.anna.id))[0]).toMatchObject({ status: 'open', closedAt: null });

    await owner
      .patch(`/follow-ups/${planned.body.followUps[0].id}`)
      .send({ status: 'done' })
      .expect(200);
    await owner.patch(`/leads/${s.anna.id}`).send({ status: 'cancelled' }).expect(200);
    await owner.patch(`/leads/${s.anna.id}`).send({ status: 'contacted' }).expect(200);
    expect((await stored(s.anna.id))[0]!.status).toBe('done');
  });

  it('does not let a role without personal data replace a note it cannot see', async () => {
    const s = await setup();
    const owner = await s.as('jonas@weber.example');
    const created = await owner
      .post('/follow-ups')
      .send({ leadId: s.anna.id, dueOn: inDays(1), note: 'Angebot' });
    const id = created.body.followUps[0].id as string;
    await ctx.owner.db
      .update(roles)
      .set({ piiAccess: false })
      .where(eq(roles.id, s.weber.roles.store_lead.id));
    const lars = await s.as('lars@weber.example');
    expect((await lars.get(`/leads/${s.anna.id}`)).body.followUps[0].note).toBeNull();
    await lars.patch(`/follow-ups/${id}`).send({ note: 'Neu' }).expect(403);
    await lars
      .patch(`/follow-ups/${id}`)
      .send({ dueOn: inDays(2) })
      .expect(200);
    expect((await stored(s.anna.id))[0]!.note).toBe('Angebot');
  });

  it('closes with the request and is exported and erased with it', async () => {
    const s = await setup();
    const owner = await s.as('jonas@weber.example');
    for (const lead of [s.anna, s.ben]) {
      await owner
        .post('/follow-ups')
        .send({ leadId: lead.id, dueOn: inDays(1), note: 'Frau Schmidt anrufen' })
        .expect(201);
    }
    await owner.patch(`/leads/${s.ben.id}`).send({ status: 'sale' }).expect(200);
    expect((await stored(s.ben.id))[0]!.status).toBe('cancelled');

    const file = await owner.get(`/leads/${s.anna.id}/export`);
    expect(file.body.followUps[0].note).toBe('Frau Schmidt anrufen');
    await owner.delete(`/leads/${s.anna.id}`).expect(204);
    expect((await stored(s.anna.id))[0]).toMatchObject({ status: 'cancelled', note: null });
  });

  it('sends one morning email per person and day, without customer data', async () => {
    const s = await setup();
    const row = { tenantId: s.weber.tenant.id, assigneeUserId: s.lars.user.id, note: 'Geheim' };
    await ctx.owner.db.insert(followUps).values([
      { ...row, leadId: s.anna.id, dueOn: '2027-01-14' },
      // Not his branch any more: not counted.
      { ...row, leadId: s.ben.id, dueOn: '2027-01-15' },
    ]);
    let now = new Date('2027-01-15T05:30:00Z');
    const mailer = createMemoryMailer();
    const jobs = createMemoryQueue();
    const deps: WorkerDeps = {
      env: ctx.env,
      db: ctx.appDb.db,
      mailer,
      sms: createMemorySms(),
      jobs,
      postWebhook: async () => ({ status: 200 }),
      logger: createLogger({ level: 'silent' }),
      now: () => now,
    };

    await queueFollowUpDigests(deps);
    expect(jobs.jobs).toHaveLength(0); // 06:30 in Berlin
    now = new Date('2027-01-15T06:05:00Z');
    await queueFollowUpDigests(deps);
    const job = { tenantId: s.weber.tenant.id, userId: s.lars.user.id };
    expect(jobs.jobs).toMatchObject([{ name: 'follow-up-digest', data: job }]);

    // Once a day, even while the mail server refuses it: the queue retries.
    await queueFollowUpDigests(deps);
    expect(jobs.jobs).toHaveLength(1);

    await sendFollowUpDigest(deps, job);
    expect(mailer.messages).toHaveLength(1);
    expect(mailer.messages[0]).toMatchObject({
      to: 'lars@weber.example',
      subject: '1 Wiedervorlage ist fällig',
    });
    expect(mailer.messages[0]!.text).toContain('Überfällig: 1');
    expect(mailer.messages[0]!.text).not.toMatch(/Anna|Geheim/);

    await queueFollowUpDigests(deps);
    expect(jobs.jobs).toHaveLength(1);
    now = new Date('2027-01-16T06:05:00Z');
    await queueFollowUpDigests(deps);
    expect(jobs.jobs).toHaveLength(2);
  });
});
