import type { SystemRoleKey } from '@showflow/shared';
import { sql } from 'drizzle-orm';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, inject } from 'vitest';

import { createApp } from '../src/app.js';
import { createDb, type DbHandle } from '../src/db/client.js';
import { locations, memberships, userLocationScopes, users } from '../src/db/schema.js';
import { parseEnv, type Env } from '../src/env.js';
import { createLogger } from '../src/lib/logger.js';
import { hashPassword } from '../src/lib/password.js';
import { createMemoryQueue } from '../src/jobs/queue.js';
import { createMemoryMailer, type MailMessage } from '../src/mail/mailer.js';
import { provisionTenant } from '../src/tenants/provision.js';

export const ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'correct horse battery';

const testDb = inject('testDb');

/**
 * `describe` for tests that need Postgres. Skipped (visibly, with the reason
 * in the title) when no test database is available.
 */
export const describeDb: typeof describe = testDb
  ? describe
  : (((name: string, fn?: () => void) =>
      describe.skip(
        `${name} [skipped: ${inject('testDbSkipReason')}]`,
        fn ?? (() => {}),
      )) as typeof describe);

export interface TestContext {
  app: Express;
  env: Env;
  mailer: { messages: MailMessage[] };
  jobs: ReturnType<typeof createMemoryQueue>;
  /** Table owner: bypasses RLS. Use for fixtures and checks only. */
  owner: DbHandle;
  /** Runtime role, subject to RLS. */
  appDb: DbHandle;
}

/** Registers hooks that provide a fresh app and an empty database per test. */
export function useTestContext(): TestContext {
  const ctx = {} as TestContext;
  let passwordHash = '';

  beforeAll(async () => {
    if (!testDb) return;
    ctx.owner = createDb(testDb.ownerUrl, { max: 2 });
    ctx.appDb = createDb(testDb.appUrl, { max: 5 });
    passwordHash = await hashPassword(PASSWORD);
    fixtures.passwordHash = passwordHash;
  });

  beforeEach(async () => {
    await ctx.owner.db.execute(
      sql`truncate tenants, users, sessions, password_reset_tokens, audit_logs restart identity cascade`,
    );
    const mailer = createMemoryMailer();
    ctx.env = parseEnv({
      DATABASE_URL: testDb!.appUrl,
      NODE_ENV: 'test',
      APP_BASE_URL: ORIGIN,
      MAIL_TRANSPORT: 'console',
    });
    ctx.mailer = mailer;
    ctx.jobs = createMemoryQueue();
    ctx.app = createApp({
      env: ctx.env,
      db: ctx.appDb.db,
      mailer,
      logger: createLogger({ level: 'silent' }),
      jobs: ctx.jobs,
    });
  });

  afterAll(async () => {
    await ctx.appDb?.close();
    await ctx.owner?.close();
  });

  return ctx;
}

const fixtures = { passwordHash: '' };

export async function createTenant(ctx: TestContext, name: string, slug: string) {
  return ctx.owner.db.transaction((tx) => provisionTenant(tx, { name, slug }));
}

export async function createUser(ctx: TestContext, email: string, name = email.split('@')[0]!) {
  const [user] = await ctx.owner.db
    .insert(users)
    .values({ email, name, passwordHash: fixtures.passwordHash })
    .returning();
  return user!;
}

export async function addMember(
  ctx: TestContext,
  tenant: Awaited<ReturnType<typeof createTenant>>,
  userId: string,
  role: SystemRoleKey | string,
  locationIds: string[] = [],
) {
  const roleId = role in tenant.roles ? tenant.roles[role as SystemRoleKey].id : role;
  const [membership] = await ctx.owner.db
    .insert(memberships)
    .values({ tenantId: tenant.tenant.id, userId, roleId })
    .returning();
  if (locationIds.length > 0) {
    await ctx.owner.db.insert(userLocationScopes).values(
      locationIds.map((locationId) => ({
        tenantId: tenant.tenant.id,
        membershipId: membership!.id,
        locationId,
      })),
    );
  }
  return membership!;
}

export async function createLocation(
  ctx: TestContext,
  tenantId: string,
  name: string,
  settings: Partial<typeof locations.$inferInsert> = {},
) {
  const [location] = await ctx.owner.db
    .insert(locations)
    .values({ tenantId, name, city: name, ...settings })
    .returning();
  return location!;
}

/** Creates a user with membership in one step. */
export async function createMember(
  ctx: TestContext,
  tenant: Awaited<ReturnType<typeof createTenant>>,
  email: string,
  role: SystemRoleKey | string,
  locationIds: string[] = [],
) {
  const user = await createUser(ctx, email);
  const membership = await addMember(ctx, tenant, user.id, role, locationIds);
  return { user, membership };
}

/** Logs in and returns the session cookie header value. */
export async function login(ctx: TestContext, email: string, password = PASSWORD) {
  const res = await request(ctx.app)
    .post('/auth/login')
    .set('Origin', ORIGIN)
    .send({ email, password });
  if (res.status !== 200) {
    throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return sessionCookie(res);
}

export function sessionCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith('sf_session='));
  if (!cookie) throw new Error('no session cookie in response');
  return cookie.split(';')[0]!;
}

/** Request builder with Origin and session cookie set. */
export function api(ctx: TestContext, cookie?: string) {
  const wrap = (r: request.Test) => {
    r.set('Origin', ORIGIN);
    if (cookie) r.set('Cookie', cookie);
    return r;
  };
  const agent = request(ctx.app);
  return {
    get: (url: string) => wrap(agent.get(url)),
    post: (url: string) => wrap(agent.post(url)),
    put: (url: string) => wrap(agent.put(url)),
    patch: (url: string) => wrap(agent.patch(url)),
    delete: (url: string) => wrap(agent.delete(url)),
  };
}

export function tokenFromMail(message: MailMessage | undefined): string {
  const match = /token=([A-Za-z0-9_-]+)/.exec(message?.text ?? '');
  if (!match) throw new Error('no token in mail');
  return match[1]!;
}
