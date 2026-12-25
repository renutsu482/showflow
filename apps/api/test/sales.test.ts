import { and, asc, eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { expect, it } from 'vitest';

import { withContext } from '../src/db/client.js';
import {
  leadEvents,
  leads,
  locations,
  roles,
  saleImports,
  sales,
  salesKeys,
} from '../src/db/schema.js';
import {
  api,
  createLocation,
  createMember,
  createTenant,
  describeDb,
  login,
  useTestContext,
} from './helpers.js';

const ANNA = { email: 'anna@kunde.example', phone: '+4940123456' };
const BEN = { email: 'ben@kunde.example', phone: '+4930654321' };

const row = (orderNo: string, more: object = {}) => ({
  orderNo,
  amountCents: 100_000,
  soldOn: '2026-12-10',
  ...more,
});

describeDb('sales import', () => {
  const ctx = useTestContext();

  async function setup() {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    const hamburg = await createLocation(ctx, weber.tenant.id, 'Hamburg');
    await createMember(ctx, weber, 'miriam@weber.example', 'manager');
    const manager = api(ctx, await login(ctx, 'miriam@weber.example'));
    const request = async (
      person: { email: string; phone: string },
      day: string,
      more: Partial<typeof leads.$inferInsert> = {},
    ) => {
      const [lead] = await ctx.owner.db
        .insert(leads)
        .values({
          tenantId: weber.tenant.id,
          locationId: hamburg.id,
          name: 'Test Person',
          channel: 'google',
          channelType: 'paid',
          createdAt: new Date(`${day}T10:00:00Z`),
          ...person,
          ...more,
        })
        .returning();
      return lead!;
    };
    const send = async (...rows: object[]) => {
      const res = await manager.post('/sales/imports').send({ fileName: 'umsatz.csv', rows });
      expect(res.status).toBe(201);
      return res.body.import;
    };
    const statusOf = async (id: string) =>
      (await ctx.owner.db.select().from(leads).where(eq(leads.id, id)))[0]!.status;
    const all = () => ctx.owner.db.select().from(sales).orderBy(asc(sales.orderRef));
    return { weber, hamburg, manager, request, send, statusOf, all };
  }

  it('matches sales, marks the requests as sold and keeps no contact data', async () => {
    const s = await setup();
    const anna = await s.request(ANNA, '2026-06-01', { status: 'cancelled' });
    const later = await s.request(ANNA, '2026-07-01');
    const old = await s.request(BEN, '2025-12-09');

    const result = await s.send(
      row('A-1', { email: 'Anna@Kunde.example' }),
      row('A-2', { phone: '040 123456', amountCents: 5_000 }),
      row('B-1', { email: BEN.email }),
      row('C-1'),
    );
    expect(result).toMatchObject({ total: 4, created: 4, updated: 0, matched: 2, unmatched: 2 });
    expect((await s.all()).map((x) => [x.orderRef, x.leadId, x.matchedBy])).toEqual([
      ['A-1', anna.id, 'email'],
      ['A-2', anna.id, 'phone'],
      ['B-1', null, null],
      ['C-1', null, null],
    ]);
    expect(await s.statusOf(anna.id)).toBe('sale');
    expect(await s.statusOf(later.id)).toBe('new');
    expect(await s.statusOf(old.id)).toBe('new');
    const events = await ctx.owner.db
      .select()
      .from(leadEvents)
      .where(eq(leadEvents.leadId, anna.id));
    expect(events.map((e) => [e.type, e.data])).toEqual([
      ['sale_import', { from: 'cancelled', to: 'sale' }],
    ]);

    const stored = await ctx.owner.db.execute<{ text: string }>(sql`
      select coalesce(string_agg(x.t, ' '), '') as text from (
        select sales::text as t from sales
        union all select sale_imports::text from sale_imports
        union all select audit_logs::text from audit_logs where action like 'sale%'
      ) x`);
    expect(stored.rows[0]!.text).toContain('A-1');
    expect(stored.rows[0]!.text).not.toMatch(/kunde\.example|123456/i);
  });

  it('counts an order once and updates it when it is imported again', async () => {
    const s = await setup();
    const anna = await s.request(ANNA, '2026-06-01');
    await s.send(row('A-1', { ...ANNA, amountCents: 1 }), row('A-1', ANNA), row('C-1'));
    expect((await s.all()).map((x) => x.amountCents)).toEqual([100_000, 100_000]);

    // Set by a user afterwards: the same file must not change it.
    await ctx.owner.db.update(leads).set({ status: 'cancelled' }).where(eq(leads.id, anna.id));
    expect(await s.send(row('A-1', ANNA), row('C-1'))).toMatchObject({ created: 0, updated: 0 });
    expect(await s.statusOf(anna.id)).toBe('cancelled');

    const again = await s.send(row('A-1', { amountCents: 70_000 }), row('C-1', ANNA));
    expect(again).toMatchObject({ created: 0, updated: 2, matched: 2 });
    expect((await s.all()).map((x) => [x.amountCents, x.leadId])).toEqual([
      [70_000, anna.id],
      [100_000, anna.id],
    ]);
  });

  it('lets a user decide when email and phone lead to different customers', async () => {
    const s = await setup();
    const anna = await s.request(ANNA, '2026-06-01');
    const ben = await s.request(BEN, '2026-05-01');
    const other = await s.request({ email: 'c@kunde.example', phone: '+4989111111' }, '2026-05-01');
    const mixed = { email: ANNA.email, phone: BEN.phone };
    expect(await s.send(row('A-1', mixed), row('A-2', mixed))).toMatchObject({ review: 2 });
    expect(await s.statusOf(anna.id)).toBe('new');

    const review = await s.manager.get('/sales/review');
    expect(review.body.total).toBe(2);
    expect(review.body.sales[0]).toMatchObject({
      orderNo: 'A-1',
      candidates: [{ id: ben.id }, { id: anna.id }],
    });
    const [first, second] = review.body.sales as Array<{ id: string }>;
    const decide = (id: string, leadId: string | null) =>
      s.manager.post(`/sales/${id}/match`).send({ leadId });
    expect((await decide(first!.id, other.id)).status).toBe(404);
    expect((await decide(first!.id, anna.id)).status).toBe(204);
    expect((await decide(first!.id, ben.id)).status).toBe(409);
    expect((await decide(second!.id, null)).status).toBe(204);
    expect(await s.statusOf(anna.id)).toBe('sale');
    expect(await s.statusOf(ben.id)).toBe('new');

    // The decisions hold when the file is imported again.
    expect(await s.send(row('A-1', mixed), row('A-2', mixed))).toMatchObject({
      updated: 0,
      review: 0,
    });
  });

  it('takes a cancelled order back unless another one is valid', async () => {
    const s = await setup();
    const anna = await s.request(ANNA, '2026-06-01', { status: 'visited' });
    await s.send(row('A-1', ANNA), row('A-2', ANNA));
    await s.send(row('A-1', { ...ANNA, cancelled: true }));
    expect(await s.statusOf(anna.id)).toBe('sale');
    await s.send(row('A-2', { ...ANNA, cancelled: true }));
    expect(await s.statusOf(anna.id)).toBe('visited');
  });

  it('undoes imports from the newest to the oldest', async () => {
    const s = await setup();
    const anna = await s.request(ANNA, '2026-06-01', { status: 'contacted' });
    const ben = await s.request(BEN, '2026-06-01');
    const first = await s.send(row('A-1', ANNA));
    const second = await s.send(row('A-1', { amountCents: 5 }), row('B-1', BEN));
    const undo = (id: string) => s.manager.post(`/sales/imports/${id}/undo`);

    const refused = await undo(first.id);
    expect([refused.status, refused.body.error.code]).toEqual([409, 'not_latest_import']);
    expect((await undo(second.id)).status).toBe(204);
    expect((await s.all()).map((x) => [x.orderRef, x.amountCents])).toEqual([['A-1', 100_000]]);
    expect(await s.statusOf(ben.id)).toBe('new');
    expect(await s.statusOf(anna.id)).toBe('sale');

    const list = await s.manager.get('/sales/imports');
    expect(list.body.imports.map((i: { canUndo: boolean }) => i.canUndo)).toEqual([false, true]);
    expect((await undo(first.id)).status).toBe(204);
    expect(await s.all()).toEqual([]);
    expect(await s.statusOf(anna.id)).toBe('contacted');
  });

  it('keeps a sale that a user had set by hand when an import is undone', async () => {
    const s = await setup();
    const anna = await s.request(ANNA, '2026-06-01', { status: 'sale' });
    const { id } = await s.send(row('A-1', ANNA));
    await s.manager.post(`/sales/imports/${id}/undo`);
    expect(await s.statusOf(anna.id)).toBe('sale');
  });

  it('forgets the order number of an erased customer but still knows the order', async () => {
    const s = await setup();
    await createMember(ctx, s.weber, 'jonas@weber.example', 'owner');
    const owner = api(ctx, await login(ctx, 'jonas@weber.example'));
    const anna = await s.request(ANNA, '2026-06-01');
    await s.send(row('GEHEIM-1', ANNA));
    const exported = await owner.get(`/leads/${anna.id}/export`);
    expect(exported.body.sales).toMatchObject([{ orderNo: 'GEHEIM-1', amountCents: 100_000 }]);
    expect((await owner.delete(`/leads/${anna.id}`)).status).toBe(204);

    const [stored] = await ctx.owner.db
      .execute<{ text: string }>(
        sql`
      select (select string_agg(sales::text, ' ') from sales)
        || (select string_agg(sale_imports::text, ' ') from sale_imports) as text`,
      )
      .then((r) => r.rows);
    expect(stored!.text).not.toContain('GEHEIM-1');

    expect(await s.send(row('GEHEIM-1', { ...ANNA, amountCents: 9 }))).toMatchObject({
      created: 0,
      updated: 1,
    });
    expect(await s.all()).toMatchObject([{ amountCents: 9, leadId: anna.id, erased: true }]);
  });

  it('is closed to other tenants and to roles without access to all contact data', async () => {
    const s = await setup();
    const brandt = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    await createMember(ctx, brandt, 'katrin@brandt.example', 'owner');
    const stranger = api(ctx, await login(ctx, 'katrin@brandt.example'));
    const anna = await s.request(ANNA, '2026-06-01');

    const foreign = await stranger.post('/sales/imports').send({ rows: [row('A-1', ANNA)] });
    expect(foreign.body.import).toMatchObject({ created: 1, matched: 0 });
    expect(await s.statusOf(anna.id)).toBe('new');
    const { id } = await s.send(row('A-1', ANNA));
    expect((await stranger.post(`/sales/imports/${id}/undo`)).status).toBe(404);
    const seen = await withContext(ctx.appDb.db, { tenantId: brandt.tenant.id }, async (tx) => [
      await tx.select().from(sales),
      await tx.select().from(saleImports),
    ]);
    expect(seen.map((rows) => rows.length)).toEqual([1, 1]);

    await createMember(ctx, s.weber, 'tobias@weber.example', 'marketing');
    await createMember(ctx, s.weber, 'lars@weber.example', 'store_lead', [s.hamburg.id]);
    for (const email of ['tobias@weber.example', 'lars@weber.example']) {
      const member = api(ctx, await login(ctx, email));
      expect((await member.post('/sales/imports').send({ rows: [row('X')] })).status).toBe(403);
      expect((await member.get('/sales/imports')).status).toBe(403);
      expect((await member.get('/sales/review')).status).toBe(403);
    }
    expect(
      await ctx.owner.db
        .select()
        .from(sales)
        .where(and(eq(sales.tenantId, s.weber.tenant.id), eq(sales.orderRef, 'X'))),
    ).toEqual([]);
  });

  it('accepts sales by webhook only with the current key', async () => {
    const s = await setup();
    const anna = await s.request(ANNA, '2026-06-01');
    const hook = (key: string | null, rows: object[] = [row('W-1', { email: ANNA.email })]) => {
      const req = request(ctx.app).post('/hooks/sales');
      if (key) req.set('Authorization', `Bearer ${key}`);
      return req.send({ rows });
    };
    const newKey = async () => {
      const res = await s.manager.post('/sales/webhook/key');
      expect(res.status).toBe(201);
      return res.body.key as string;
    };

    expect((await hook(null)).status).toBe(401);
    const first = await newKey();
    const second = await newKey();
    expect((await hook(first)).status).toBe(401);
    expect((await hook('wrong')).status).toBe(401);
    expect((await hook(second, [])).status).toBe(400);

    const res = await hook(second);
    expect(res.status).toBe(201);
    expect(res.body.import).toMatchObject({ created: 1, matched: 1 });
    expect(await s.statusOf(anna.id)).toBe('sale');
    const list = await s.manager.get('/sales/imports');
    expect(list.body.imports[0]).toMatchObject({ source: 'webhook', createdByName: null });
    expect(JSON.stringify(await ctx.owner.db.select().from(salesKeys))).not.toContain(second);

    const brandt = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    await createMember(ctx, brandt, 'katrin@brandt.example', 'owner');
    const stranger = api(ctx, await login(ctx, 'katrin@brandt.example'));
    expect((await stranger.get('/sales/webhook')).body.keyCreatedAt).toBeNull();
    await createMember(ctx, s.weber, 'mara@weber.example', 'marketing');
    const marketing = api(ctx, await login(ctx, 'mara@weber.example'));
    expect((await marketing.post('/sales/webhook/key')).status).toBe(403);
  });

  it('shows revenue in the overview and the sales in the request', async () => {
    const s = await setup();
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
    const anna = await s.request(ANNA, day(3));
    const overview = async () => (await s.manager.get('/overview')).body;
    expect((await overview()).kpis.revenue).toBeNull();

    const sale = row('A-1', { email: ANNA.email, soldOn: day(1), amountCents: 123_450 });
    await s.send(sale);
    const after = await overview();
    expect(after.kpis).toMatchObject({ sales: 1, revenue: { amount: 1234.5, currency: 'EUR' } });
    expect(after.channels[0].revenue.amount).toBe(1234.5);
    expect(after.branches[0].revenue.amount).toBe(1234.5);
    expect((await s.manager.get(`/leads/${anna.id}`)).body.sales).toMatchObject([
      { orderNo: 'A-1', amountCents: 123_450, cancelled: false },
    ]);

    await s.send({ ...sale, cancelled: true });
    expect((await overview()).kpis).toMatchObject({ sales: 0, revenue: { amount: 0 } });

    // Without access to personal data the amounts stay, the order numbers do not.
    await ctx.owner.db
      .update(roles)
      .set({ piiAccess: false })
      .where(eq(roles.id, s.weber.roles.manager.id));
    expect((await s.manager.get(`/leads/${anna.id}`)).body.sales).toMatchObject([
      { orderNo: null, amountCents: 123_450 },
    ]);
  });

  it('keeps what a later import or an undo knows nothing about', async () => {
    const s = await setup();
    const anna = await s.request(ANNA, '2026-06-01');
    await s.request(BEN, '2026-06-01');
    const both = { email: ANNA.email, phone: BEN.phone };

    await s.send(row('A-1', both), row('C-1', { ...ANNA, cancelled: true }));
    // No contact data: the open review stays. No "cancelled": the Storno stays.
    const second = await s.send(row('A-1', { amountCents: 5 }), row('C-1'));
    let stored = await s.all();
    expect(stored.map((x) => [x.matchStatus, x.cancelled])).toEqual([
      ['review', false],
      ['matched', true],
    ]);

    const decide = () => s.manager.post(`/sales/${stored[0]!.id}/match`).send({ leadId: anna.id });
    await ctx.owner.db.update(leads).set({ anonymizedAt: new Date() }).where(eq(leads.id, anna.id));
    expect((await decide()).status).toBe(404);
    await ctx.owner.db.update(leads).set({ anonymizedAt: null }).where(eq(leads.id, anna.id));
    expect((await decide()).status).toBe(204);

    expect((await s.manager.post(`/sales/imports/${second.id}/undo`)).status).toBe(204);
    stored = await s.all();
    expect(stored[0]).toMatchObject({ leadId: anna.id, matchedBy: 'user', amountCents: 100_000 });
  });

  it('keeps no history row for a webhook call that changes nothing', async () => {
    const s = await setup();
    const key = (await s.manager.post('/sales/webhook/key')).body.key as string;
    const hook = () =>
      request(ctx.app)
        .post('/hooks/sales')
        .set('Authorization', `Bearer ${key}`)
        .send({ rows: [row('W\u0000-1')] });
    expect((await hook()).body.import).toMatchObject({ created: 1 });
    const again = await hook();
    expect(again.body.import).toMatchObject({ id: null, created: 0, updated: 0 });
    expect((await s.all()).map((x) => x.orderRef)).toEqual(['W-1']);
    expect((await s.manager.get('/sales/imports')).body.imports).toHaveLength(1);
  });

  it('reads a local phone number in every country the business has a branch in', async () => {
    const s = await setup();
    const wien = await createLocation(ctx, s.weber.tenant.id, 'Wien');
    const eva = await s.request(
      { email: 'eva@kunde.example', phone: '+436641234567' },
      '2026-06-01',
    );
    const local = { phone: '0664 1234567' };

    // Without a branch in Austria the number is read as a German one.
    expect(await s.send(row('A-1', local))).toMatchObject({ matched: 0 });
    await ctx.owner.db.update(locations).set({ country: 'AT' }).where(eq(locations.id, wien.id));
    expect(await s.send(row('A-1', local))).toMatchObject({ matched: 1 });
    expect((await s.all())[0]).toMatchObject({ leadId: eva.id, matchedBy: 'phone' });
  });

  it('takes 5,000 rows at once', async () => {
    const s = await setup();
    const rows = Array.from({ length: 5000 }, (_, i) =>
      row(`N-${i}`, { email: `kunde${i}@example.com`, phone: '040 123456' }),
    );
    expect(await s.send(...rows)).toMatchObject({ created: 5000 });
  }, 30_000);
});
