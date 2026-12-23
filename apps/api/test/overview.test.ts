import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { appointments, leadEvents, leads } from '../src/db/schema.js';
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
const isoDay = (date: Date) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(date);

describeDb('overview', () => {
  const ctx = useTestContext();

  async function setup() {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    const hamburg = await createLocation(ctx, weber.tenant.id, 'Hamburg');
    const berlin = await createLocation(ctx, weber.tenant.id, 'Berlin');
    await createMember(ctx, weber, 'jonas@weber.example', 'owner');
    await createMember(ctx, weber, 'tobias@weber.example', 'marketing');
    await createMember(ctx, weber, 'lars@weber.example', 'store_lead', [hamburg.id]);

    const insert = async (values: Partial<typeof leads.$inferInsert> & { name: string }) => {
      const [row] = await ctx.owner.db
        .insert(leads)
        .values({
          tenantId: weber.tenant.id,
          locationId: hamburg.id,
          email: 'kunde@example.com',
          phone: '+4940123456',
          channel: 'google',
          channelType: 'paid',
          ...values,
        })
        .returning();
      return row!;
    };
    // Noon two days ago, well inside the active hours in summer and winter time.
    const noon = new Date(Math.floor((Date.now() - 2 * DAY) / DAY) * DAY + 11 * 3_600_000);

    const sold = await insert({
      name: 'Anna Schmidt',
      status: 'sale',
      createdAt: noon,
      acknowledgedAt: new Date(noon.getTime() + 6 * 60_000),
    });
    // Had an appointment, cancelled afterwards: still counts as appointment.
    const cancelled = await insert({
      name: 'Ben Koch',
      status: 'cancelled',
      createdAt: noon,
      acknowledgedAt: new Date(noon.getTime() + 20 * 60_000),
      escalatedAt: new Date(noon.getTime() + 15 * 60_000),
    });
    await ctx.owner.db.insert(leadEvents).values([
      {
        tenantId: weber.tenant.id,
        leadId: cancelled.id,
        type: 'status_changed',
        data: { from: 'new', to: 'appointment' },
      },
      {
        tenantId: weber.tenant.id,
        leadId: cancelled.id,
        type: 'status_changed',
        data: { from: 'appointment', to: 'cancelled' },
      },
    ]);
    // Status still "new", but a completed appointment exists.
    const visited = await insert({
      name: 'Clara Vogt',
      locationId: berlin.id,
      channel: 'instagram',
      channelType: 'organic',
      createdAt: noon,
    });
    await ctx.owner.db.insert(appointments).values({
      tenantId: weber.tenant.id,
      leadId: visited.id,
      locationId: berlin.id,
      startsAt: new Date(noon.getTime() + DAY),
      endsAt: new Date(noon.getTime() + DAY + 3_600_000),
      status: 'completed',
    });
    // A repeat request never counts.
    await insert({ name: 'Anna Schmidt', createdAt: noon, duplicateOfLeadId: sold.id });
    // Anonymized requests keep counting, except as open: nobody can act on them.
    await insert({
      name: '',
      email: '',
      phone: '',
      channel: 'direct',
      channelType: 'direct',
      createdAt: noon,
      anonymizedAt: new Date(),
    });
    // The period before: one request, sold.
    await insert({
      name: 'Dora Lang',
      status: 'sale',
      createdAt: new Date(noon.getTime() - 10 * DAY),
    });
    // A week around the fixture; the week before holds only Dora Lang.
    const from = isoDay(new Date(noon.getTime() - 4 * DAY));
    const to = isoDay(new Date(noon.getTime() + 2 * DAY));
    return { weber, hamburg, berlin, noon, from, to, period: `from=${from}&to=${to}` };
  }

  it('reports KPIs, funnel, channels, branches and recent requests', async () => {
    const s = await setup();
    const cookie = await login(ctx, 'jonas@weber.example');
    const { from, to } = s;

    const res = await api(ctx, cookie).get(`/overview?${s.period}`);
    expect(res.status).toBe(200);
    expect(res.body.range).toMatchObject({ from, to });
    expect(res.body.activeHours).toEqual({ fromHour: 8, toHour: 20 });
    expect(res.body.kpis).toMatchObject({
      requests: 4,
      appointments: 3,
      visited: 2,
      sales: 1,
      closeRate: 0.25,
      responseMinutes: 13,
      openUnacknowledged: 1,
      revenue: null,
      previous: { requests: 1, sales: 1, closeRate: 1 },
    });
    expect(res.body.funnel).toEqual([
      { stage: 'requests', total: 4, byType: { paid: 2, organic: 1, direct: 1 } },
      { stage: 'appointments', total: 3, byType: { paid: 2, organic: 1, direct: 0 } },
      { stage: 'visited', total: 2, byType: { paid: 1, organic: 1, direct: 0 } },
      { stage: 'sales', total: 1, byType: { paid: 1, organic: 0, direct: 0 } },
    ]);
    expect(res.body.channels[0]).toMatchObject({
      channel: 'google',
      channelType: 'paid',
      requests: 2,
      appointments: 2,
      sales: 1,
    });
    const hamburg = res.body.branches.find(
      (b: { locationId: string }) => b.locationId === s.hamburg.id,
    );
    expect(hamburg).toMatchObject({
      name: 'Hamburg',
      requests: 3,
      sales: 1,
      responseMinutes: 13,
      escalated: 1,
    });
    expect(hamburg.acknowledgedInTimeRate).toBeCloseTo(1 / 3);
    // Repeats are listed, anonymized requests are not.
    expect(res.body.recent).toHaveLength(4);
    expect(res.body.recent.every((l: { name: string }) => l.name !== '')).toBe(true);
  });

  it('filters by branch, type and channel', async () => {
    const s = await setup();
    const cookie = await login(ctx, 'jonas@weber.example');
    const get = (query: string) => api(ctx, cookie).get(`/overview?${s.period}&${query}`);

    const berlin = await get(`locationId=${s.berlin.id}`);
    expect(berlin.body.kpis).toMatchObject({ requests: 1, visited: 1, sales: 0 });
    expect(berlin.body.branches.map((b: { name: string }) => b.name)).toEqual(['Berlin']);

    expect((await get('channelType=direct')).body.kpis.requests).toBe(1);
    expect((await get('channel=google')).body.kpis.requests).toBe(2);
    expect((await get('channelType=paid,organic')).body.kpis.requests).toBe(3);

    // The default period (30 days) also holds the request from the week before.
    expect((await api(ctx, cookie).get('/overview')).body.kpis.requests).toBe(5);
    expect((await api(ctx, cookie).get('/overview?from=2026-01-01')).status).toBe(400);
    expect((await api(ctx, cookie).get('/overview?from=2024-01-01&to=2026-01-01')).status).toBe(
      400,
    );
  });

  it('masks names for roles without personal data and needs the overview permission', async () => {
    const s = await setup();
    const marketing = await login(ctx, 'tobias@weber.example');
    const res = await api(ctx, marketing).get(`/overview?${s.period}`);
    expect(res.status).toBe(200);
    expect(res.body.kpis.requests).toBe(4);
    expect(res.body.recent.map((l: { name: string }) => l.name).sort()).toEqual([
      'A. S.',
      'A. S.',
      'B. K.',
      'C. V.',
    ]);
    expect(JSON.stringify(res.body)).not.toContain('kunde@example.com');

    const lars = await login(ctx, 'lars@weber.example');
    expect((await api(ctx, lars).get('/overview')).status).toBe(403);

    // Sanity: the fixture is in this tenant only.
    const other = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    await createMember(ctx, other, 'ida@brandt.example', 'owner');
    const ida = await login(ctx, 'ida@brandt.example');
    const empty = await api(ctx, ida).get('/overview');
    expect(empty.body.kpis).toMatchObject({ requests: 0, closeRate: null, responseMinutes: null });
    expect(empty.body.recent).toEqual([]);
    expect(
      await ctx.owner.db.select().from(leads).where(eq(leads.tenantId, s.weber.tenant.id)),
    ).toHaveLength(6);
  });
});
