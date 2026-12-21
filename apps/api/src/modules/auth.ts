import {
  forgotPasswordBodySchema,
  loginBodySchema,
  resetPasswordBodySchema,
  switchTenantBodySchema,
  updateProfileBodySchema,
} from '@showflow/shared';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { Router } from 'express';

import { writeAudit } from '../audit/audit.js';
import { buildMe, listMembershipTenantIds } from '../auth/me.js';
import {
  clearSessionCookie,
  createSession,
  deleteSession,
  deleteUserSessions,
  setSessionCookie,
} from '../auth/session.js';
import { withContext } from '../db/client.js';
import { passwordResetTokens, sessions, users } from '../db/schema.js';
import { AppError, badRequest, forbidden, unauthorized } from '../lib/errors.js';
import { limiter } from '../lib/http.js';
import { hashPassword, verifyDummyPassword, verifyPassword } from '../lib/password.js';
import { generateToken, hashToken } from '../lib/tokens.js';
import { passwordResetEmail } from '../mail/templates.js';
import { requireAuth, tenantContext } from '../middleware/auth.js';
import type { AppDeps } from '../types.js';
import { toE164 } from '../widget/intake.js';

const invalidCredentials = () =>
  new AppError(401, 'invalid_credentials', 'Invalid email or password');

export function authRouter(deps: AppDeps): Router {
  const { db, env, mailer } = deps;
  const router = Router();

  router.post('/auth/login', limiter({ windowMinutes: 15, limit: 10 }), async (req, res) => {
    const body = loginBodySchema.parse(req.body);

    const [user] = await db.select().from(users).where(eq(users.email, body.email)).limit(1);
    if (!user) {
      await verifyDummyPassword(body.password);
      await writeAudit(db, req.auditContext, {
        tenantId: null,
        actorUserId: null,
        action: 'auth.login_failed',
        metadata: { reason: 'unknown_email' },
      });
      throw invalidCredentials();
    }
    if (!(await verifyPassword(user.passwordHash, body.password))) {
      await writeAudit(db, req.auditContext, {
        tenantId: null,
        actorUserId: user.id,
        action: 'auth.login_failed',
        metadata: { reason: 'wrong_password' },
      });
      throw invalidCredentials();
    }

    const tenantIds = await listMembershipTenantIds(db, user.id);
    if (tenantIds.length === 0) throw forbidden('No active membership');
    if (body.tenantId && !tenantIds.includes(body.tenantId)) throw forbidden('Not a member');
    const tenantId = body.tenantId ?? (tenantIds[0] as string);

    const session = await withContext(db, { tenantId, userId: user.id }, async (tx) => {
      const created = await createSession(tx, env, {
        userId: user.id,
        tenantId,
        ip: req.auditContext.ip,
        userAgent: req.auditContext.userAgent,
      });
      await tx
        .update(users)
        .set({ lastLoginAt: sql`now()` })
        .where(eq(users.id, user.id));
      await writeAudit(tx, req.auditContext, {
        tenantId,
        actorUserId: user.id,
        action: 'auth.login',
      });
      return created;
    });

    setSessionCookie(res, env, session.token, session.expiresAt);
    res.json(await buildMe(db, user.id, tenantId));
  });

  router.post('/auth/logout', async (req, res) => {
    const auth = req.auth;
    if (auth) {
      await withContext(db, { tenantId: auth.activeTenantId, userId: auth.userId }, async (tx) => {
        await deleteSession(tx, auth.sessionId);
        await writeAudit(tx, req.auditContext, {
          tenantId: auth.activeTenantId,
          actorUserId: auth.userId,
          action: 'auth.logout',
        });
      });
    }
    clearSessionCookie(res, env);
    res.status(204).end();
  });

  router.get('/auth/me', requireAuth(deps), async (req, res) => {
    const ctx = tenantContext(req);
    res.json(await buildMe(db, ctx.userId, ctx.tenantId));
  });

  // Own profile: name and the mobile number used for SMS notifications.
  router.patch('/auth/me', requireAuth(deps), async (req, res) => {
    const ctx = tenantContext(req);
    const body = updateProfileBodySchema.parse(req.body);
    let phone: string | null | undefined;
    if (body.phone !== undefined) {
      phone = body.phone === null ? null : toE164(body.phone, 'DE');
      if (phone === null && body.phone !== null) {
        throw badRequest('validation_error', 'Invalid request', [
          { path: 'phone', message: 'Invalid phone number' },
        ]);
      }
    }
    await withContext(db, { tenantId: ctx.tenantId, userId: ctx.userId }, async (tx) => {
      await tx
        .update(users)
        .set({
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(phone !== undefined ? { phone } : {}),
        })
        .where(eq(users.id, ctx.userId));
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'user.profile_updated',
        entityType: 'user',
        entityId: ctx.userId,
        metadata: { fields: Object.keys(body) },
      });
    });
    res.json(await buildMe(db, ctx.userId, ctx.tenantId));
  });

  router.post('/auth/switch-tenant', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw unauthorized();
    const { tenantId } = switchTenantBodySchema.parse(req.body);

    const tenantIds = await listMembershipTenantIds(db, auth.userId);
    if (!tenantIds.includes(tenantId)) throw forbidden('Not a member');

    await withContext(db, { tenantId, userId: auth.userId }, async (tx) => {
      await tx
        .update(sessions)
        .set({ activeTenantId: tenantId })
        .where(eq(sessions.id, auth.sessionId));
      await writeAudit(tx, req.auditContext, {
        tenantId,
        actorUserId: auth.userId,
        action: 'auth.switch_tenant',
      });
    });
    res.json(await buildMe(db, auth.userId, tenantId));
  });

  router.post(
    '/auth/password/forgot',
    limiter({ windowMinutes: 60, limit: 5 }),
    async (req, res) => {
      const { email } = forgotPasswordBodySchema.parse(req.body);
      const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

      // Same response whether or not the account exists.
      if (user) {
        const token = generateToken();
        const expiresAt = new Date(Date.now() + env.PASSWORD_RESET_TTL_MINUTES * 60 * 1000);
        await db.transaction(async (tx) => {
          await tx
            .delete(passwordResetTokens)
            .where(
              and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)),
            );
          await tx
            .insert(passwordResetTokens)
            .values({ tokenHash: hashToken(token), userId: user.id, expiresAt });
          await writeAudit(tx, req.auditContext, {
            tenantId: null,
            actorUserId: user.id,
            action: 'auth.password_reset_requested',
          });
        });

        const url = new URL('/reset-password', env.APP_BASE_URL);
        url.searchParams.set('token', token);
        try {
          await mailer.send(
            passwordResetEmail({ to: user.email, locale: user.locale, url: url.href, expiresAt }),
          );
        } catch (err) {
          req.log.error({ err }, 'failed to send password reset email');
        }
      }
      res.status(202).json({ status: 'accepted' });
    },
  );

  router.post(
    '/auth/password/reset',
    limiter({ windowMinutes: 15, limit: 10 }),
    async (req, res) => {
      const body = resetPasswordBodySchema.parse(req.body);
      const tokenHash = hashToken(body.token);
      const passwordHash = await hashPassword(body.password);

      await db.transaction(async (tx) => {
        // Marking the token used first makes concurrent resets with one token fail.
        const [token] = await tx
          .update(passwordResetTokens)
          .set({ usedAt: sql`now()` })
          .where(
            and(
              eq(passwordResetTokens.tokenHash, tokenHash),
              isNull(passwordResetTokens.usedAt),
              gt(passwordResetTokens.expiresAt, sql`now()`),
            ),
          )
          .returning({ userId: passwordResetTokens.userId });
        if (!token) throw badRequest('invalid_token', 'The reset link is invalid or has expired');

        await tx.update(users).set({ passwordHash }).where(eq(users.id, token.userId));
        await tx
          .delete(passwordResetTokens)
          .where(
            and(eq(passwordResetTokens.userId, token.userId), isNull(passwordResetTokens.usedAt)),
          );
        // Sign out everywhere: a reset usually means the old password is not trusted.
        await deleteUserSessions(tx, token.userId);
        await writeAudit(tx, req.auditContext, {
          tenantId: null,
          actorUserId: token.userId,
          action: 'auth.password_reset',
        });
      });

      clearSessionCookie(res, env);
      res.status(204).end();
    },
  );

  return router;
}
