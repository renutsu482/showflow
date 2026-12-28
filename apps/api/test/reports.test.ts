import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { leads, roles } from '../src/db/schema.js';
import {
  api,
  createLocation,
  createMember,
  createTenant,
  describeDb,
  login,
  useTestContext,
} from './helpers.js';

describeDb('reports', () => {
  const ctx = useTestContext();
  const PERIOD = 'from=2026-10-01&to=2026-12-31';

  async function setup() {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    const hamburg = await createLocation(ctx, weber.tenant.id, 'Hamburg');
    const berlin = await createLocation(ctx, weber.tenant.id, 'Berlin');
    await createMember(ctx, weber, 'jonas@weber.example', 'owner');
    await createMember(ctx, weber, 'tobias@weber.example', 'marketing');
    await createMember(ctx, weber, 'lars@weber.example', 'store_lead', [hamburg.id]);
    const base = {
      tenantId: weber.tenant.id,
      locationId: hamburg.id,
      name: 'Anna Schmidt',
      email: 'kunde@example.com',
      phone: '+4940123456',
      channel: 'google',
      channelType: 'paid' as const,
    };
    const [first] = await ctx.owner.db
      .insert(leads)
      .values({
        ...base,
        utmCampaign: 'herbst',
        status: 'sale',
        createdAt: new Date('2026-10-05T10:00:00Z'),
      })
      .returning();
    await ctx.owner.db.insert(leads).values([
      // Late in the evening of the last day: still inside.
      { ...base, locationId: berlin.id, createdAt: new Date('2026-12-31T22:30:00Z') },
      // Already the new year in Berlin.
      { ...base, createdAt: new Date('2026-12-31T23:30:00Z') },
      { ...base, duplicateOfLeadId: first!.id, createdAt: new Date('2026-10-06T10:00:00Z') },
      {
        ...base,
        name: '',
        email: '',
        phone: '',
        channel: 'direct',
        channelType: 'direct',
        createdAt: new Date('2026-11-10T10:00:00Z'),
        anonymizedAt: new Date(),
      },
    ]);
    return { weber, hamburg, berlin };
  }

  it('shows the same totals as the overview, over time and by group', async () => {
    const s = await setup();
    const cookie = await login(ctx, 'jonas@weber.example');
    const res = await api(ctx, cookie).get(`/reports?${PERIOD}`);
    expect(res.status).toBe(200);
    expect(res.body.totals).toEqual({
      requests: 3,
      appointments: 1,
      visited: 1,
      sales: 1,
      closeRate: 1 / 3,
      revenue: null,
    });
    const overview = await api(ctx, cookie).get(`/overview?${PERIOD}`);
    expect(overview.body.kpis).toMatchObject(res.body.totals);
    expect(
      res.body.timeline.map((r: { start: string; requests: number }) => [r.start, r.requests]),
    ).toEqual([
      ['2026-10-01', 1],
      ['2026-11-01', 1],
      ['2026-12-01', 1],
    ]);
    for (const group of Object.values(res.body.groups) as Array<Array<{ requests: number }>>) {
      expect(group.reduce((sum, r) => sum + r.requests, 0)).toBe(3);
    }

    const berlin = await api(ctx, cookie).get(
      `/reports?${PERIOD}&interval=week&locationId=${s.berlin.id}`,
    );
    expect(berlin.body.totals.requests).toBe(1);
    expect(berlin.body.groups.branch.map((r: { name: string }) => r.name)).toEqual(['Berlin']);
    expect(berlin.body.timeline.at(-1)).toMatchObject({ start: '2026-12-28', requests: 1 });
  });

  it('refuses long periods and unknown intervals', async () => {
    await setup();
    const cookie = await login(ctx, 'jonas@weber.example');
    const status = async (query: string) =>
      (await api(ctx, cookie).get(`/reports?${query}`)).status;
    expect(await status('from=2024-01-01&to=2026-01-01')).toBe(400);
    expect(await status('from=2026-01-01')).toBe(400);
    expect(await status('interval=day')).toBe(400);
  });

  it('needs the permission, keeps to the branches of the role and to the tenant', async () => {
    const s = await setup();
    const marketing = await api(ctx, await login(ctx, 'tobias@weber.example')).get(
      `/reports?${PERIOD}`,
    );
    expect(marketing.status).toBe(200);
    expect(JSON.stringify(marketing.body)).not.toMatch(/Schmidt|kunde@example/);

    const lars = await login(ctx, 'lars@weber.example');
    expect((await api(ctx, lars).get('/reports')).status).toBe(403);
    // A role that may see reports, but only for its branches.
    await ctx.owner.db
      .update(roles)
      .set({ permissions: { ...s.weber.roles.store_lead.permissions, reports: 'view' } })
      .where(eq(roles.id, s.weber.roles.store_lead.id));
    const scoped = await api(ctx, lars).get(`/reports?${PERIOD}`);
    expect(scoped.body.totals.requests).toBe(2);
    expect(scoped.body.groups.branch.map((r: { name: string }) => r.name)).toEqual(['Hamburg']);
    const foreign = await api(ctx, lars).get(`/reports?${PERIOD}&locationId=${s.berlin.id}`);
    expect(foreign.body.totals.requests).toBe(0);

    const other = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    await createMember(ctx, other, 'ida@brandt.example', 'owner');
    const ida = await api(ctx, await login(ctx, 'ida@brandt.example')).get(`/reports?${PERIOD}`);
    expect(ida.body.totals.requests).toBe(0);
    expect(ida.body.groups.branch).toEqual([]);
  });
});
