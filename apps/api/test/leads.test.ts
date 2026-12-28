import { and, eq, sql } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { withContext } from '../src/db/client.js';
import {
  appointments,
  auditLogs,
  leadConsents,
  leadEvents,
  leads,
  notifications,
  roles,
} from '../src/db/schema.js';
import { sendNotification, sweep, type WorkerDeps } from '../src/jobs/handlers.js';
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

const ANSWER = {
  fieldId: 'f_comment1',
  type: 'textarea' as const,
  label: 'Wünsche',
  value: 'Bitte nach 18 Uhr anrufen',
};

/** Hidden values are personal data like any other answer. */
const HIDDEN = {
  fieldId: 'f_hidden001',
  type: 'hidden' as const,
  label: 'Kampagne',
  value: 'herbst-42',
};

describeDb('leads workspace', () => {
  const ctx = useTestContext();

  async function setup() {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    const hamburg = await createLocation(ctx, weber.tenant.id, 'Hamburg');
    const berlin = await createLocation(ctx, weber.tenant.id, 'Berlin');
    const owner = await createMember(ctx, weber, 'jonas@weber.example', 'owner');
    const manager = await createMember(ctx, weber, 'miriam@weber.example', 'manager');
    const lars = await createMember(ctx, weber, 'lars@weber.example', 'store_lead', [hamburg.id]);
    await createMember(ctx, weber, 'tobias@weber.example', 'marketing');

    const insert = async (values: Partial<typeof leads.$inferInsert> & { name: string }) => {
      const [row] = await ctx.owner.db
        .insert(leads)
        .values({
          tenantId: weber.tenant.id,
          locationId: hamburg.id,
          email: `${values.name.toLowerCase().replace(/\s+/g, '.')}@example.com`,
          phone: '+4940123456',
          channel: 'google',
          channelType: 'paid',
          ...values,
        })
        .returning();
      return row!;
    };
    const anna = await insert({
      name: 'Anna Schmidt',
      phone: '+491701234567',
      createdAt: new Date(Date.now() - 3 * 86_400_000),
      preferredDate: '2099-01-15',
      timeWindow: 'afternoon',
    });
    const ben = await insert({
      name: 'Ben Koch',
      locationId: berlin.id,
      status: 'contacted',
      channel: 'direct',
      channelType: 'direct',
      createdAt: new Date(Date.now() - 86_400_000),
    });
    const annaAgain = await insert({ name: 'Anna Schmidt', duplicateOfLeadId: anna.id });
    await ctx.owner.db.insert(leadConsents).values({
      tenantId: weber.tenant.id,
      leadId: anna.id,
      kind: 'privacy',
      granted: true,
      consentTextId: (
        await ctx.owner.db.execute<{ id: string }>(sql`select id from consent_texts limit 1`)
      ).rows[0]!.id,
      text: 'Ich stimme zu.',
      source: 'widget',
      ip: '203.0.113.0',
      userAgent: 'Mozilla/5.0',
    });
    return { weber, hamburg, berlin, owner, manager, lars, anna, ben, annaAgain };
  }

  it('lists leads with filters, search, sorting and paging', async () => {
    const s = await setup();
    const cookie = await login(ctx, 'jonas@weber.example');
    const list = (query: string) => api(ctx, cookie).get(`/leads${query}`);

    const all = await list('');
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(3);
    expect(all.body.leads.map((l: { id: string }) => l.id)).toEqual([
      s.annaAgain.id,
      s.ben.id,
      s.anna.id,
    ]);
    expect(all.body.leads[1].locationName).toBe('Berlin');

    expect((await list(`?locationId=${s.berlin.id}`)).body.total).toBe(1);
    expect((await list('?status=contacted,sale')).body.leads[0].id).toBe(s.ben.id);
    expect((await list('?channelType=direct')).body.total).toBe(1);
    expect((await list('?duplicates=exclude')).body.total).toBe(2);
    expect((await list('?ack=open')).body.total).toBe(3);
    await ctx.owner.db
      .update(leads)
      .set({ acknowledgedAt: new Date() })
      .where(eq(leads.id, s.anna.id));
    await ctx.owner.db.update(leads).set({ status: 'cancelled' }).where(eq(leads.id, s.ben.id));
    const open = await list('?ack=open');
    expect(open.body.leads.map((l: { id: string }) => l.id)).toEqual([s.annaAgain.id]);
    await ctx.owner.db.update(leads).set({ status: 'contacted' }).where(eq(leads.id, s.ben.id));
    expect((await list('?q=koch')).body.leads[0].id).toBe(s.ben.id);
    // Phone search with the national format.
    expect((await list('?q=0170%201234')).body.leads[0].id).toBe(s.anna.id);
    expect((await list('?q=%25')).body.total).toBe(0);

    const sorted = await list('?sort=name&dir=asc&pageSize=2&page=2');
    expect(sorted.body).toMatchObject({ total: 3, page: 2, pageSize: 2 });
    expect(sorted.body.leads[0].name).toBe('Ben Koch');

    expect((await list('?status=unknown')).status).toBe(400);
  });

  it('keeps store leads to their branches, in the API and in row level security', async () => {
    const s = await setup();
    const lars = await login(ctx, 'lars@weber.example');
    const list = await api(ctx, lars).get('/leads');
    expect(list.body.total).toBe(2);
    expect(
      list.body.leads.every((l: { locationName: string }) => l.locationName === 'Hamburg'),
    ).toBe(true);
    expect((await api(ctx, lars).get(`/leads/${s.ben.id}`)).status).toBe(404);
    expect(
      (await api(ctx, lars).patch(`/leads/${s.anna.id}`).send({ locationId: s.berlin.id })).status,
    ).toBe(403);

    // The same rule in the database, without the API filter.
    const visible = await withContext(
      ctx.appDb.db,
      { tenantId: s.weber.tenant.id, userId: s.lars.user.id },
      (tx) => tx.select({ id: leads.id }).from(leads),
    );
    expect(visible.map((v) => v.id).sort()).toEqual([s.anna.id, s.annaAgain.id].sort());
    await expect(
      withContext(ctx.appDb.db, { tenantId: s.weber.tenant.id, userId: s.lars.user.id }, (tx) =>
        tx.update(leads).set({ locationId: s.berlin.id }).where(eq(leads.id, s.anna.id)),
      ),
    ).rejects.toMatchObject({ cause: { code: '42501' } });

    const marketing = await login(ctx, 'tobias@weber.example');
    expect((await api(ctx, marketing).get('/leads')).status).toBe(403);
  });

  it('masks personal data for roles without access to it', async () => {
    const s = await setup();
    await ctx.owner.db
      .update(roles)
      .set({ piiAccess: false })
      .where(eq(roles.id, s.weber.roles.manager.id));
    await ctx.owner.db.update(leads).set({ answers: [ANSWER, HIDDEN] });
    const cookie = await login(ctx, 'miriam@weber.example');
    const list = await api(ctx, cookie).get(`/leads?q=koch`);
    expect(list.body.leads[0]).not.toHaveProperty('answers');
    expect(list.body.leads[0]).toMatchObject({
      name: 'B. K.',
      email: 'b•••@example.com',
      phone: '•••56',
    });
    const detail = await api(ctx, cookie).get(`/leads/${s.ben.id}`);
    expect(detail.body.lead.name).toBe('B. K.');
    expect(detail.body.lead.answers).toEqual([
      { ...ANSWER, value: null },
      { ...HIDDEN, value: null },
    ]);
  });

  it('groups leads by status for the board', async () => {
    await setup();
    const cookie = await login(ctx, 'jonas@weber.example');
    const board = await api(ctx, cookie).get('/leads/board');
    expect(board.status).toBe(200);
    const columns = Object.fromEntries(
      board.body.columns.map((c: { status: string; total: number }) => [c.status, c.total]),
    );
    expect(columns).toEqual({
      new: 2,
      contacted: 1,
      appointment: 0,
      visited: 0,
      sale: 0,
      cancelled: 0,
    });
  });

  it('changes status, adds notes and acknowledges from the app', async () => {
    const s = await setup();
    const cookie = await login(ctx, 'lars@weber.example');

    const cancelled = await api(ctx, cookie)
      .patch(`/leads/${s.anna.id}`)
      .send({ status: 'cancelled', reason: 'Kein Interesse mehr' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.lead.status).toBe('cancelled');
    expect(cancelled.body.events[0]).toMatchObject({
      type: 'status_changed',
      actorName: 'lars',
      data: { from: 'new', to: 'cancelled', reason: 'Kein Interesse mehr' },
    });

    const noted = await api(ctx, cookie)
      .post(`/leads/${s.anna.id}/notes`)
      .send({ text: 'Rückruf am Montag' });
    expect(noted.status).toBe(201);
    expect(noted.body.events[0]).toMatchObject({
      type: 'note',
      data: { text: 'Rückruf am Montag' },
    });

    const acked = await api(ctx, cookie).post(`/leads/${s.anna.id}/acknowledge`);
    expect(acked.body.lead).toMatchObject({ acknowledgedBy: 'lars' });
    const again = await api(ctx, cookie).post(`/leads/${s.anna.id}/acknowledge`);
    expect(again.body.lead.acknowledgedAt).toBe(acked.body.lead.acknowledgedAt);

    const audit = await ctx.owner.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityId, s.anna.id), eq(auditLogs.action, 'lead.updated')));
    expect(audit[0]!.metadata).toEqual({ status: { from: 'new', to: 'cancelled' } });
  });

  it('notifies the new branch when an unacknowledged lead moves', async () => {
    const s = await setup();
    await ctx.owner.db
      .update(leads)
      .set({ dispatchedAt: new Date(), escalationDueAt: new Date(Date.now() + 600_000) })
      .where(eq(leads.id, s.anna.id));
    const [queued] = await ctx.owner.db
      .insert(notifications)
      .values({
        tenantId: s.weber.tenant.id,
        leadId: s.anna.id,
        kind: 'new_lead',
        channel: 'sms',
        recipientAddress: '+491700000000',
        scheduledFor: new Date(Date.now() + 3_600_000),
      })
      .returning();
    const cookie = await login(ctx, 'jonas@weber.example');

    const moved = await api(ctx, cookie)
      .patch(`/leads/${s.anna.id}`)
      .send({ locationId: s.berlin.id });
    expect(moved.status).toBe(200);
    expect(moved.body.lead.locationName).toBe('Berlin');
    const [lead] = await ctx.owner.db.select().from(leads).where(eq(leads.id, s.anna.id));
    expect(lead).toMatchObject({ dispatchedAt: null, escalationDueAt: null });
    const [old] = await ctx.owner.db
      .select()
      .from(notifications)
      .where(eq(notifications.id, queued!.id));
    expect(old!.status).toBe('cancelled');
    expect(ctx.jobs.jobs).toEqual([
      {
        name: 'lead-dispatch',
        data: { tenantId: s.weber.tenant.id, leadId: s.anna.id },
        options: { singletonKey: s.anna.id },
      },
    ]);
  });

  it('books, moves, completes and cancels appointments and tells the customer', async () => {
    const s = await setup();
    const cookie = await login(ctx, 'lars@weber.example');
    const startsAt = '2099-01-15T14:00:00+01:00';

    const created = await api(ctx, cookie).post('/appointments').send({
      leadId: s.anna.id,
      locationId: s.hamburg.id,
      startsAt,
      endsAt: '2099-01-15T15:00:00+01:00',
      note: 'Küchenplanung',
    });
    expect(created.status).toBe(201);
    const id = created.body.appointment.id as string;
    const detail = await api(ctx, cookie).get(`/leads/${s.anna.id}`);
    expect(detail.body.lead.status).toBe('appointment');
    expect(detail.body.appointments[0]).toMatchObject({
      id,
      locationName: 'Hamburg',
      timezone: 'Europe/Berlin',
    });

    // Only branches in scope.
    expect(
      (
        await api(ctx, cookie).post('/appointments').send({
          leadId: s.anna.id,
          locationId: s.berlin.id,
          startsAt,
          endsAt: '2099-01-15T15:00:00+01:00',
        })
      ).status,
    ).toBe(403);

    const moved = await api(ctx, cookie)
      .patch(`/appointments/${id}`)
      .send({ startsAt: '2099-01-16T10:00:00+01:00', endsAt: '2099-01-16T11:00:00+01:00' });
    expect(moved.body.appointment.sequence).toBe(1);

    const range = await api(ctx, cookie).get(
      `/appointments?from=2099-01-12T00:00:00Z&to=2099-01-19T00:00:00Z&locationId=${s.hamburg.id}`,
    );
    expect(range.body.appointments).toHaveLength(1);
    expect(range.body.appointments[0]).toMatchObject({ name: 'Anna Schmidt', status: 'scheduled' });

    const sent = await ctx.owner.db
      .select()
      .from(notifications)
      .where(eq(notifications.appointmentId, id));
    expect(sent.map((n) => n.kind).sort()).toEqual([
      'appointment_scheduled',
      'appointment_updated',
    ]);
    expect(ctx.jobs.jobs.filter((j) => j.name === 'notification-send')).toHaveLength(2);

    // The worker sends the change with the calendar entry.
    const mailer = createMemoryMailer();
    const deps: WorkerDeps = {
      env: ctx.env,
      db: ctx.appDb.db,
      mailer,
      sms: createMemorySms(),
      jobs: createMemoryQueue(),
      postWebhook: async () => ({ status: 200 }),
      logger: createLogger({ level: 'silent' }),
    };
    const update = sent.find((n) => n.kind === 'appointment_updated')!;
    await sendNotification(deps, { tenantId: s.weber.tenant.id, notificationId: update.id });
    expect(mailer.messages[0]).toMatchObject({
      to: 'anna.schmidt@example.com',
      subject: 'Ihr Termin bei Küchenstudio Weber wurde geändert',
    });
    const ics = mailer.messages[0]!.attachments![0]!.content;
    expect(ics).toContain(`UID:appointment-${id}@showflow`);
    expect(ics).toContain('SEQUENCE:1');
    expect(ics).toContain('DTSTART:20990116T090000Z');
    expect(ics).toContain('STATUS:CONFIRMED');

    const done = await api(ctx, cookie)
      .patch(`/appointments/${id}`)
      .send({ status: 'completed', notifyCustomer: true });
    expect(done.status).toBe(200);
    expect((await api(ctx, cookie).get(`/leads/${s.anna.id}`)).body.lead.status).toBe('visited');

    // A second appointment, cancelled without telling the customer.
    const second = await api(ctx, cookie).post('/appointments').send({
      leadId: s.anna.id,
      locationId: s.hamburg.id,
      startsAt: '2099-02-01T10:00:00+01:00',
      endsAt: '2099-02-01T11:00:00+01:00',
      notifyCustomer: false,
    });
    const cancel = await api(ctx, cookie)
      .patch(`/appointments/${second.body.appointment.id}`)
      .send({ status: 'cancelled', notifyCustomer: true });
    expect(cancel.body.appointment.status).toBe('cancelled');
    const cancelMessage = (
      await ctx.owner.db
        .select()
        .from(notifications)
        .where(eq(notifications.appointmentId, second.body.appointment.id))
    )[0]!;
    expect(cancelMessage.kind).toBe('appointment_cancelled');
    await sendNotification(deps, { tenantId: s.weber.tenant.id, notificationId: cancelMessage.id });
    expect(mailer.messages[1]!.attachments![0]!.content).toContain('METHOD:CANCEL');
    // Booking did not move the lead back from visited.
    expect((await api(ctx, cookie).get(`/leads/${s.anna.id}`)).body.lead.status).toBe('visited');

    // A branch with appointments cannot be deleted.
    const owner = await login(ctx, 'jonas@weber.example');
    const removeBranch = await api(ctx, owner).delete(`/locations/${s.hamburg.id}`);
    expect(removeBranch.status).toBe(409);
    expect(removeBranch.body.error.code).toBe('location_in_use');
  });

  it('exports and anonymizes a lead for owners only', async () => {
    const s = await setup();
    const owner = await login(ctx, 'jonas@weber.example');
    const manager = await login(ctx, 'miriam@weber.example');
    await api(ctx, owner).post(`/leads/${s.anna.id}/notes`).send({ text: 'Tel. privat 0170 999' });
    await ctx.owner.db
      .update(leads)
      .set({ answers: [ANSWER, HIDDEN] })
      .where(eq(leads.id, s.anna.id));
    const detail = await api(ctx, owner).get(`/leads/${s.anna.id}`);
    expect(detail.body.lead.answers).toEqual([ANSWER, HIDDEN]);

    expect((await api(ctx, manager).get(`/leads/${s.anna.id}/export`)).status).toBe(403);
    expect((await api(ctx, manager).delete(`/leads/${s.anna.id}`)).status).toBe(403);

    const exported = await api(ctx, owner).get(`/leads/${s.anna.id}/export`);
    expect(exported.status).toBe(200);
    expect(exported.headers['content-disposition']).toContain('attachment');
    expect(exported.body.lead).toMatchObject({ name: 'Anna Schmidt', phone: '+491701234567' });
    expect(exported.body.lead.answers).toEqual([ANSWER, HIDDEN]);
    expect(exported.body.consents[0]).toMatchObject({ kind: 'privacy', ip: '203.0.113.0' });
    expect(exported.body.events.some((e: { type: string }) => e.type === 'note')).toBe(true);

    expect((await api(ctx, owner).delete(`/leads/${s.anna.id}`)).status).toBe(204);
    const [row] = await ctx.owner.db.select().from(leads).where(eq(leads.id, s.anna.id));
    expect(row).toMatchObject({ name: '', email: '', phone: '', status: 'new', channel: 'google' });
    expect(row!.anonymizedAt).not.toBeNull();
    expect(row!.answers).toEqual([]);
    const [consent] = await ctx.owner.db
      .select()
      .from(leadConsents)
      .where(eq(leadConsents.leadId, s.anna.id));
    expect(consent).toMatchObject({ ip: null, userAgent: null });
    const notes = await ctx.owner.db
      .select()
      .from(leadEvents)
      .where(and(eq(leadEvents.leadId, s.anna.id), eq(leadEvents.type, 'note')));
    expect(notes[0]!.data).toEqual({});

    expect((await api(ctx, owner).get(`/leads/${s.anna.id}`)).status).toBe(404);
    expect((await api(ctx, owner).get('/leads')).body.total).toBe(2);
    const [audit] = await ctx.owner.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'lead.anonymized'));
    expect(audit).toMatchObject({ entityId: s.anna.id, metadata: {} });

    // Staff type the interest and the note freely.
    const entered = await api(ctx, owner).post('/leads').send({
      locationId: s.hamburg.id,
      name: 'Eva Kurz',
      phone: '040 555111',
      source: 'phone',
      interest: 'Küche für Eva Kurz, Elbchaussee 1',
      note: 'Ruft abends an',
    });
    const id = entered.body.lead.id as string;
    expect((await api(ctx, owner).delete(`/leads/${id}`)).status).toBe(204);
    const [erased] = await ctx.owner.db.select().from(leads).where(eq(leads.id, id));
    expect(erased!.interest).toBeNull();
    const events = await ctx.owner.db.select().from(leadEvents).where(eq(leadEvents.leadId, id));
    expect(JSON.stringify(events)).not.toContain('Ruft abends an');
  });

  it('keeps appointments inside their tenant', async () => {
    const s = await setup();
    const cookie = await login(ctx, 'jonas@weber.example');
    await api(ctx, cookie).post('/appointments').send({
      leadId: s.anna.id,
      locationId: s.hamburg.id,
      startsAt: '2099-01-15T14:00:00+01:00',
      endsAt: '2099-01-15T15:00:00+01:00',
    });
    const other = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    const rows = await withContext(ctx.appDb.db, { tenantId: other.tenant.id }, (tx) =>
      tx.select().from(appointments),
    );
    expect(rows).toHaveLength(0);
    await expect(
      withContext(ctx.appDb.db, { tenantId: s.weber.tenant.id }, (tx) => tx.delete(appointments)),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
  });

  const workerDeps = (): WorkerDeps => ({
    env: ctx.env,
    db: ctx.appDb.db,
    mailer: createMemoryMailer(),
    sms: createMemorySms(),
    jobs: createMemoryQueue(),
    postWebhook: async () => ({ status: 200 }),
    logger: createLogger({ level: 'silent' }),
  });
  const rowOf = async (id: string) =>
    (await ctx.owner.db.select().from(leads).where(eq(leads.id, id)))[0]!;

  it('records a request entered by staff without notifying anyone', async () => {
    const s = await setup();
    const cookie = await login(ctx, 'lars@weber.example');
    const res = await api(ctx, cookie).post('/leads').send({
      locationId: s.hamburg.id,
      name: 'Eva Kurz',
      phone: '040 555111',
      source: 'phone',
      note: 'x',
    });
    expect(res.status).toBe(201);
    expect(res.body.lead).toMatchObject({
      status: 'contacted',
      channel: 'phone',
      channelType: 'direct',
      phone: '+4940555111',
      email: '',
      duplicateOf: null,
    });
    expect(res.body.consents).toEqual([]);
    expect(res.body.events.map((e: { type: string }) => e.type).sort()).toEqual([
      'created',
      'note',
    ]);
    expect(res.body.notifications).toEqual([]);

    const id = res.body.lead.id as string;
    const row = await rowOf(id);
    expect(row).toMatchObject({
      source: 'staff',
      locale: 'de',
      formId: null,
      escalationDueAt: null,
      acknowledgedByUserId: s.lars.user.id,
    });
    expect(row.dispatchedAt).not.toBeNull();
    expect(row.acknowledgedAt).not.toBeNull();
    const [audit] = await ctx.owner.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityId, id), eq(auditLogs.action, 'lead.created')));
    expect(audit?.metadata).toEqual({ locationId: s.hamburg.id });
    expect(ctx.jobs.jobs).toEqual([]);

    // The sweep looks for requests nobody was told about.
    await ctx.owner.db.update(leads).set({ createdAt: new Date(Date.now() - 3_600_000) });
    const deps = workerDeps();
    const queue = createMemoryQueue();
    await sweep({ ...deps, jobs: queue });
    const swept = queue.jobs.map((j) => (j.data as { leadId?: string }).leadId);
    expect(swept).toContain(s.ben.id);
    expect(swept).not.toContain(id);

    // Acknowledged at once, but that is no response time.
    const overview = await api(ctx, await login(ctx, 'jonas@weber.example')).get('/overview');
    expect(overview.body.kpis.responseMinutes).toBeNull();
  });

  it('never takes two customers with a missing email or phone for the same one', async () => {
    const s = await setup();
    const cookie = await login(ctx, 'jonas@weber.example');
    const enter = async (contact: { email?: string; phone?: string }) => {
      const res = await api(ctx, cookie)
        .post('/leads')
        .send({ locationId: s.hamburg.id, name: 'Kunde', source: 'showroom', ...contact });
      expect(res.status).toBe(201);
      return res.body.lead;
    };
    // Without an email.
    const first = await enter({ phone: '040 555111' });
    expect((await enter({ phone: '040 555222' })).duplicateOf).toBeNull();
    // Without a phone number.
    expect(await enter({ email: 'a@example.com' })).toMatchObject({
      phone: '',
      duplicateOf: null,
    });
    expect((await enter({ email: 'b@example.com' })).duplicateOf).toBeNull();
    // The same customer again.
    const again = await enter({ phone: '+49 40 555111' });
    expect(again.duplicateOf.id).toBe(first.id);
    const detail = await api(ctx, cookie).get(`/leads/${again.id}`);
    expect(detail.body.events.map((e: { type: string }) => e.type).sort()).toEqual([
      'created',
      'duplicate_detected',
    ]);
    expect((await enter({ email: 'A@Example.com' })).duplicateOf).not.toBeNull();
  });

  it('finds duplicates in other branches without showing them to a store lead', async () => {
    const s = await setup();
    const cookie = await login(ctx, 'lars@weber.example');
    const res = await api(ctx, cookie).post('/leads').send({
      locationId: s.hamburg.id,
      name: 'Ben Koch',
      email: 'ben.koch@example.com',
      source: 'referral',
    });
    expect(res.status).toBe(201);
    expect(res.body.lead.duplicateOf).toBeNull();
    expect((await rowOf(res.body.lead.id)).duplicateOfLeadId).toBe(s.ben.id);
  });

  it('keeps a missing email or phone empty for roles that see masked data', async () => {
    const s = await setup();
    const owner = await login(ctx, 'jonas@weber.example');
    const enter = (contact: { email?: string; phone?: string }) =>
      api(ctx, owner)
        .post('/leads')
        .send({ locationId: s.hamburg.id, name: 'Eva Kurz', source: 'phone', ...contact });
    const noEmail = (await enter({ phone: '040 555111' })).body.lead.id;
    const noPhone = (await enter({ email: 'eva@example.com' })).body.lead.id;
    await ctx.owner.db
      .update(roles)
      .set({ piiAccess: false })
      .where(eq(roles.id, s.weber.roles.manager.id));
    const masked = await login(ctx, 'miriam@weber.example');
    expect((await api(ctx, masked).get(`/leads/${noEmail}`)).body.lead).toMatchObject({
      email: '',
      phone: '•••11',
    });
    expect((await api(ctx, masked).get(`/leads/${noPhone}`)).body.lead).toMatchObject({
      email: 'e•••@example.com',
      phone: '',
    });
  });

  it('refuses requests from staff who may not enter them', async () => {
    const s = await setup();
    const body = {
      locationId: s.hamburg.id,
      name: 'Eva Kurz',
      phone: '040 555111',
      source: 'phone',
    };
    const post = async (email: string, over: object = {}) =>
      api(ctx, await login(ctx, email))
        .post('/leads')
        .send({ ...body, ...over });

    expect((await post('tobias@weber.example')).status).toBe(403);
    expect((await post('lars@weber.example', { locationId: s.berlin.id })).status).toBe(403);
    await ctx.owner.db
      .update(roles)
      .set({ piiAccess: false })
      .where(eq(roles.id, s.weber.roles.manager.id));
    expect((await post('miriam@weber.example')).status).toBe(403);

    for (const over of [
      { phone: '00000' },
      { phone: '' },
      { locationId: '00000000-0000-4000-8000-000000000000' },
    ]) {
      const res = await post('jonas@weber.example', over);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('validation_error');
    }
    expect(await ctx.owner.db.select().from(leads)).toHaveLength(3);
  });
});
