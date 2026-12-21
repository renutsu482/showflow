import { and, eq, gt, sql } from 'drizzle-orm';
import type { Response } from 'express';

import type { Database, Executor } from '../db/client.js';
import { sessions } from '../db/schema.js';
import type { Env } from '../env.js';
import { generateToken, hashToken } from '../lib/tokens.js';
import type { SessionAuth } from '../types.js';

export const SESSION_COOKIE = 'sf_session';

const DAY_MS = 24 * 60 * 60 * 1000;
/** last_seen_at is written at most this often, to avoid a write per request. */
const TOUCH_INTERVAL_MS = 60 * 1000;

type SessionEnv = Pick<Env, 'SESSION_IDLE_DAYS' | 'SESSION_ABSOLUTE_DAYS' | 'COOKIE_SECURE'>;

export async function createSession(
  executor: Executor,
  env: SessionEnv,
  params: { userId: string; tenantId: string | null; ip: string | null; userAgent: string | null },
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + env.SESSION_ABSOLUTE_DAYS * DAY_MS);
  await executor.insert(sessions).values({
    id: hashToken(token),
    userId: params.userId,
    activeTenantId: params.tenantId,
    ip: params.ip,
    userAgent: params.userAgent,
    expiresAt,
  });
  return { token, expiresAt };
}

/** Returns the session for a cookie token, or null if unknown, expired or idle too long. */
export async function loadSession(
  db: Database,
  env: SessionEnv,
  token: string,
): Promise<SessionAuth | null> {
  const id = hashToken(token);
  const now = Date.now();
  const idleCutoff = new Date(now - env.SESSION_IDLE_DAYS * DAY_MS);

  const [row] = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.id, id),
        gt(sessions.expiresAt, new Date(now)),
        gt(sessions.lastSeenAt, idleCutoff),
      ),
    )
    .limit(1);
  if (!row) return null;

  if (now - row.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await db
      .update(sessions)
      .set({ lastSeenAt: sql`now()` })
      .where(eq(sessions.id, id));
  }

  return { sessionId: row.id, userId: row.userId, activeTenantId: row.activeTenantId };
}

export async function deleteSession(executor: Executor, sessionId: string): Promise<void> {
  await executor.delete(sessions).where(eq(sessions.id, sessionId));
}

export async function deleteUserSessions(executor: Executor, userId: string): Promise<void> {
  await executor.delete(sessions).where(eq(sessions.userId, userId));
}

export function setSessionCookie(
  res: Response,
  env: SessionEnv,
  token: string,
  expiresAt: Date,
): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: Response, env: SessionEnv): void {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
  });
}
