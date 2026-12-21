import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { invitations, memberships, users } from '../src/db/schema.js';
import {
  api,
  createLocation,
  createMember,
  createTenant,
  describeDb,
  login,
  PASSWORD,
  sessionCookie,
  tokenFromMail,
  useTestContext,
} from './helpers.js';

describeDb('invitations', () => {
  const ctx = useTestContext();

  async function setup() {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    const hamburg = await createLocation(ctx, weber.tenant.id, 'Hamburg');
    await createMember(ctx, weber, 'jonas@weber.example', 'owner');
    const cookie = await login(ctx, 'jonas@weber.example');
    return { weber, hamburg, cookie };
  }

  it('invites a new store lead who accepts and is signed in with the right scope', async () => {
    const { weber, hamburg, cookie } = await setup();

    const created = await api(ctx, cookie)
      .post('/invitations')
      .send({
        email: 'Lars@Weber.example',
        roleId: weber.roles.store_lead.id,
        locationIds: [hamburg.id],
      });
    expect(created.status).toBe(201);
    expect(created.body.invitation).not.toHaveProperty('tokenHash');
    expect(created.body.invitation.email).toBe('lars@weber.example');

    const mail = ctx.mailer.messages[0];
    expect(mail?.to).toBe('lars@weber.example');
    expect(mail?.subject).toBe('Einladung zu Küchenstudio Weber bei Showflow');
    const token = tokenFromMail(mail);

    const preview = await api(ctx).get(`/invitations/token/${token}`);
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({
      tenantName: 'Küchenstudio Weber',
      email: 'lars@weber.example',
      role: { key: 'store_lead' },
      accountExists: false,
    });

    const accepted = await api(ctx)
      .post(`/invitations/token/${token}/accept`)
      .send({ name: 'Lars Petersen', password: 'a long enough secret' });
    expect(accepted.status).toBe(201);
    expect(accepted.body.role.key).toBe('store_lead');
    expect(accepted.body.locationIds).toEqual([hamburg.id]);

    const me = await api(ctx, sessionCookie(accepted)).get('/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.name).toBe('Lars Petersen');

    const again = await api(ctx)
      .post(`/invitations/token/${token}/accept`)
      .send({ name: 'Lars Petersen', password: 'a long enough secret' });
    expect(again.status).toBe(404);
  });

  it('requires the current password when the invited email already has an account', async () => {
    const { weber, cookie } = await setup();
    const brandt = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    await createMember(ctx, brandt, 'katrin@brandt.example', 'owner');

    await api(ctx, cookie)
      .post('/invitations')
      .send({ email: 'katrin@brandt.example', roleId: weber.roles.marketing.id });
    const token = tokenFromMail(ctx.mailer.messages[0]);

    const preview = await api(ctx).get(`/invitations/token/${token}`);
    expect(preview.body.accountExists).toBe(true);

    const wrong = await api(ctx)
      .post(`/invitations/token/${token}/accept`)
      .send({ password: 'not the password' });
    expect(wrong.status).toBe(401);

    const ok = await api(ctx)
      .post(`/invitations/token/${token}/accept`)
      .send({ password: PASSWORD });
    expect(ok.status).toBe(201);
    expect(ok.body.tenants).toHaveLength(2);
    expect(ok.body.tenant.id).toBe(weber.tenant.id);
  });

  it('requires locations for location-scoped roles', async () => {
    const { weber, cookie } = await setup();
    const res = await api(ctx, cookie)
      .post('/invitations')
      .send({ email: 'new@weber.example', roleId: weber.roles.store_lead.id });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('locations_required');
  });

  it('rejects roles and locations of another tenant', async () => {
    const { weber, cookie } = await setup();
    const brandt = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    const bremen = await createLocation(ctx, brandt.tenant.id, 'Bremen');

    const foreignRole = await api(ctx, cookie)
      .post('/invitations')
      .send({ email: 'x@weber.example', roleId: brandt.roles.manager.id });
    expect(foreignRole.status).toBe(400);

    const foreignLocation = await api(ctx, cookie)
      .post('/invitations')
      .send({
        email: 'x@weber.example',
        roleId: weber.roles.store_lead.id,
        locationIds: [bremen.id],
      });
    expect(foreignLocation.status).toBe(400);
    expect(ctx.mailer.messages).toHaveLength(0);
  });

  it('rejects inviting an existing member', async () => {
    const { weber, cookie } = await setup();
    const res = await api(ctx, cookie)
      .post('/invitations')
      .send({ email: 'jonas@weber.example', roleId: weber.roles.manager.id });
    expect(res.status).toBe(409);
  });

  it('is only available to roles with user management', async () => {
    const { weber } = await setup();
    await createMember(ctx, weber, 'miriam@weber.example', 'manager');
    const managerCookie = await login(ctx, 'miriam@weber.example');
    const res = await api(ctx, managerCookie)
      .post('/invitations')
      .send({ email: 'z@weber.example', roleId: weber.roles.marketing.id });
    expect(res.status).toBe(403);
    expect((await api(ctx, managerCookie).get('/invitations')).status).toBe(403);
  });

  it('only lets owners invite owners', async () => {
    const { weber, cookie } = await setup();
    // A custom role with user management but without being owner.
    const role = await api(ctx, cookie)
      .post('/roles')
      .send({
        name: 'Personal',
        permissions: {
          overview: 'none',
          leads: 'none',
          appointments: 'none',
          followups: 'none',
          reports: 'none',
          forms: 'none',
          ad_accounts: 'none',
          settings: 'none',
          users: 'edit',
        },
        piiAccess: false,
        locationScoped: false,
      });
    await createMember(ctx, weber, 'hr@weber.example', role.body.role.id);
    const hrCookie = await login(ctx, 'hr@weber.example');

    const res = await api(ctx, hrCookie)
      .post('/invitations')
      .send({ email: 'boss@weber.example', roleId: weber.roles.owner.id });
    expect(res.status).toBe(403);
  });

  it('revokes earlier invitations for the same email and on request', async () => {
    const { weber, cookie } = await setup();
    const send = () =>
      api(ctx, cookie)
        .post('/invitations')
        .send({ email: 'tobias@weber.example', roleId: weber.roles.marketing.id });

    await send();
    const firstToken = tokenFromMail(ctx.mailer.messages[0]);
    const second = await send();
    expect((await api(ctx).get(`/invitations/token/${firstToken}`)).status).toBe(404);

    const list = await api(ctx, cookie).get('/invitations');
    expect(list.body.invitations).toHaveLength(1);

    const revoked = await api(ctx, cookie).delete(`/invitations/${second.body.invitation.id}`);
    expect(revoked.status).toBe(204);
    const secondToken = tokenFromMail(ctx.mailer.messages[1]);
    expect((await api(ctx).get(`/invitations/token/${secondToken}`)).status).toBe(404);
  });

  it('does not accept expired invitations', async () => {
    const { weber, cookie } = await setup();
    await api(ctx, cookie)
      .post('/invitations')
      .send({ email: 'late@weber.example', roleId: weber.roles.marketing.id });
    const token = tokenFromMail(ctx.mailer.messages[0]);
    await ctx.owner.db.update(invitations).set({ expiresAt: new Date(Date.now() - 1000) });

    const res = await api(ctx)
      .post(`/invitations/token/${token}/accept`)
      .send({ name: 'Late', password: 'a long enough secret' });
    expect(res.status).toBe(404);
    expect(
      await ctx.owner.db.select().from(users).where(eq(users.email, 'late@weber.example')),
    ).toEqual([]);
    expect(await ctx.owner.db.select().from(memberships)).toHaveLength(1);
  });
});
