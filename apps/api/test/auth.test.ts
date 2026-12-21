import { desc, eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { expect, it } from 'vitest';

import { auditLogs, passwordResetTokens, sessions } from '../src/db/schema.js';
import {
  addMember,
  api,
  createMember,
  createTenant,
  describeDb,
  login,
  ORIGIN,
  PASSWORD,
  tokenFromMail,
  useTestContext,
} from './helpers.js';

describeDb('auth', () => {
  const ctx = useTestContext();

  async function ownerSetup() {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    const owner = await createMember(ctx, weber, 'jonas@weber.example', 'owner');
    return { weber, owner };
  }

  it('logs in with a secure, httpOnly session cookie and returns the profile', async () => {
    const { weber } = await ownerSetup();
    const res = await api(ctx)
      .post('/auth/login')
      .send({ email: 'Jonas@Weber.example ', password: PASSWORD });

    expect(res.status).toBe(200);
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0]!;
    expect(cookie).toMatch(/^sf_session=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(res.body.tenant).toMatchObject({ id: weber.tenant.id, name: 'Küchenstudio Weber' });
    expect(res.body.role).toMatchObject({ key: 'owner', piiAccess: true });
    expect(res.body.user).not.toHaveProperty('passwordHash');
  });

  it('stores only a hash of the session token', async () => {
    await ownerSetup();
    const cookie = await login(ctx, 'jonas@weber.example');
    const token = cookie.split('=')[1]!;
    const rows = await ctx.owner.db.select({ id: sessions.id }).from(sessions);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).not.toBe(token);
  });

  it('rejects a wrong password and an unknown email with the same error', async () => {
    await ownerSetup();
    const wrong = await api(ctx)
      .post('/auth/login')
      .send({ email: 'jonas@weber.example', password: 'wrong password' });
    const unknown = await api(ctx)
      .post('/auth/login')
      .send({ email: 'nobody@weber.example', password: 'wrong password' });

    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);

    const failures = await ctx.owner.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'auth.login_failed'));
    expect(failures).toHaveLength(2);
    expect(failures.every((f) => f.tenantId === null)).toBe(true);
    // Email addresses are not written to the audit log.
    expect(JSON.stringify(failures)).not.toContain('nobody@weber.example');
  });

  it('rate limits login attempts', async () => {
    await ownerSetup();
    let last = 0;
    for (let i = 0; i < 11; i++) {
      const res = await api(ctx)
        .post('/auth/login')
        .send({ email: 'jonas@weber.example', password: 'wrong password' });
      last = res.status;
    }
    expect(last).toBe(429);
  });

  it('requires a session for /auth/me', async () => {
    const res = await api(ctx).get('/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('unauthorized');
  });

  it('logs out and invalidates the session', async () => {
    await ownerSetup();
    const cookie = await login(ctx, 'jonas@weber.example');
    expect((await api(ctx, cookie).get('/auth/me')).status).toBe(200);

    expect((await api(ctx, cookie).post('/auth/logout')).status).toBe(204);
    expect((await api(ctx, cookie).get('/auth/me')).status).toBe(401);
  });

  it('expires sessions after the idle timeout', async () => {
    await ownerSetup();
    const cookie = await login(ctx, 'jonas@weber.example');
    await ctx.owner.db.update(sessions).set({ lastSeenAt: sql`now() - interval '8 days'` });
    expect((await api(ctx, cookie).get('/auth/me')).status).toBe(401);
  });

  it('expires sessions at the absolute lifetime', async () => {
    await ownerSetup();
    const cookie = await login(ctx, 'jonas@weber.example');
    await ctx.owner.db.update(sessions).set({ expiresAt: sql`now() - interval '1 second'` });
    expect((await api(ctx, cookie).get('/auth/me')).status).toBe(401);
  });

  it('switches between tenants the user belongs to, and only those', async () => {
    const { owner } = await ownerSetup();
    const brandt = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    const other = await createTenant(ctx, 'Fremdfirma', 'fremd');
    await addMember(ctx, brandt, owner.user.id, 'marketing');

    const cookie = await login(ctx, 'jonas@weber.example');
    const me = await api(ctx, cookie).get('/auth/me');
    expect(me.body.tenants).toHaveLength(2);

    const switched = await api(ctx, cookie)
      .post('/auth/switch-tenant')
      .send({ tenantId: brandt.tenant.id });
    expect(switched.status).toBe(200);
    expect(switched.body.tenant.id).toBe(brandt.tenant.id);
    expect(switched.body.role).toMatchObject({ key: 'marketing', piiAccess: false });

    const denied = await api(ctx, cookie)
      .post('/auth/switch-tenant')
      .send({ tenantId: other.tenant.id });
    expect(denied.status).toBe(403);
  });

  it('loses access immediately when the membership is removed', async () => {
    const { weber } = await ownerSetup();
    const lead = await createMember(ctx, weber, 'lars@weber.example', 'manager');
    const cookie = await login(ctx, 'lars@weber.example');
    await ctx.owner.db.execute(sql`delete from memberships where id = ${lead.membership.id}`);
    expect((await api(ctx, cookie).get('/auth/me')).status).toBe(403);
  });

  describeDb('CSRF origin check', () => {
    it('rejects state-changing requests from a foreign origin', async () => {
      await ownerSetup();
      const res = await request(ctx.app)
        .post('/auth/login')
        .set('Origin', 'https://evil.example')
        .send({ email: 'jonas@weber.example', password: PASSWORD });
      expect(res.status).toBe(403);
    });

    it('rejects cookie-carrying requests without Origin or Referer', async () => {
      await ownerSetup();
      const cookie = await login(ctx, 'jonas@weber.example');
      const res = await request(ctx.app).post('/auth/logout').set('Cookie', cookie);
      expect(res.status).toBe(403);
    });

    it('accepts a matching Referer when Origin is missing', async () => {
      await ownerSetup();
      const res = await request(ctx.app)
        .post('/auth/login')
        .set('Referer', `${ORIGIN}/login`)
        .send({ email: 'jonas@weber.example', password: PASSWORD });
      expect(res.status).toBe(200);
    });
  });

  describeDb('password reset', () => {
    it('answers the same for known and unknown emails and only mails known ones', async () => {
      await ownerSetup();
      const known = await api(ctx)
        .post('/auth/password/forgot')
        .send({ email: 'jonas@weber.example' });
      const unknown = await api(ctx)
        .post('/auth/password/forgot')
        .send({ email: 'nobody@weber.example' });
      expect(known.status).toBe(202);
      expect(unknown.status).toBe(202);
      expect(known.body).toEqual(unknown.body);
      expect(ctx.mailer.messages).toHaveLength(1);
      expect(ctx.mailer.messages[0]!.to).toBe('jonas@weber.example');
      expect(ctx.mailer.messages[0]!.subject).toBe('Showflow-Passwort zurücksetzen');
    });

    it('resets the password once, signs out everywhere and allows the new password', async () => {
      await ownerSetup();
      const oldSession = await login(ctx, 'jonas@weber.example');
      await api(ctx).post('/auth/password/forgot').send({ email: 'jonas@weber.example' });
      const token = tokenFromMail(ctx.mailer.messages[0]);

      const reset = await api(ctx)
        .post('/auth/password/reset')
        .send({ token, password: 'a brand new passphrase' });
      expect(reset.status).toBe(204);

      expect((await api(ctx, oldSession).get('/auth/me')).status).toBe(401);
      await expect(login(ctx, 'jonas@weber.example')).rejects.toThrow();
      await login(ctx, 'jonas@weber.example', 'a brand new passphrase');

      const again = await api(ctx)
        .post('/auth/password/reset')
        .send({ token, password: 'another passphrase!' });
      expect(again.status).toBe(400);
      expect(again.body.error.code).toBe('invalid_token');
    });

    it('rejects expired tokens and too short passwords', async () => {
      await ownerSetup();
      await api(ctx).post('/auth/password/forgot').send({ email: 'jonas@weber.example' });
      const token = tokenFromMail(ctx.mailer.messages[0]);

      const short = await api(ctx).post('/auth/password/reset').send({ token, password: 'short' });
      expect(short.status).toBe(400);
      expect(short.body.error.code).toBe('validation_error');

      await ctx.owner.db
        .update(passwordResetTokens)
        .set({ expiresAt: sql`now() - interval '1 minute'` });
      const expired = await api(ctx)
        .post('/auth/password/reset')
        .send({ token, password: 'a brand new passphrase' });
      expect(expired.status).toBe(400);
    });
  });

  it('writes login and logout to the tenant audit log with a truncated IP', async () => {
    const { weber } = await ownerSetup();
    const cookie = await login(ctx, 'jonas@weber.example');
    await api(ctx, cookie).post('/auth/logout');
    const entries = await ctx.owner.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.tenantId, weber.tenant.id))
      .orderBy(desc(auditLogs.id));
    expect(entries.map((e) => e.action)).toEqual(['auth.logout', 'auth.login']);
    // supertest connects from loopback, which is truncated like any other address.
    expect(entries[0]!.ip).toMatch(/^(127\.0\.0\.0|0:0:0::)$/);
    expect(entries[0]!.requestId).toBeTruthy();
  });
});
