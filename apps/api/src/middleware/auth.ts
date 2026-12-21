import { hasAccess, type AccessLevel, type Module } from '@showflow/shared';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { loadTenantContext } from '../auth/context.js';
import { loadSession, SESSION_COOKIE } from '../auth/session.js';
import { withContext } from '../db/client.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import type { AppDeps, TenantContext } from '../types.js';

/** Resolves the session cookie into `req.auth`. Never rejects a request. */
export function sessionMiddleware({ db, env }: AppDeps): RequestHandler {
  return async (req, _res, next) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token === 'string' && token.length > 0 && token.length <= 200) {
      const session = await loadSession(db, env, token);
      if (session) req.auth = session;
    }
    next();
  };
}

/**
 * Requires a signed-in member of the active tenant and loads `req.ctx`.
 * Membership and role are re-read on every request, so removing a member or
 * changing a role takes effect immediately.
 */
export function requireAuth({ db }: AppDeps): RequestHandler {
  return async (req, _res, next) => {
    const auth = req.auth;
    if (!auth) throw unauthorized();
    if (!auth.activeTenantId) throw forbidden('No active tenant');

    const tenantId = auth.activeTenantId;
    const ctx = await withContext(db, { tenantId, userId: auth.userId }, (tx) =>
      loadTenantContext(tx, tenantId, auth.userId),
    );
    if (!ctx) throw forbidden('Not a member of the active tenant');

    req.ctx = ctx;
    next();
  };
}

/** Passes if the member's role grants at least one of the given accesses. */
export function requirePermission(
  ...required: Array<[Module, Exclude<AccessLevel, 'none'>]>
): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const ctx = req.ctx;
    if (!ctx) throw unauthorized();
    const allowed = required.some(([module, level]) =>
      hasAccess(ctx.role.permissions, module, level),
    );
    if (!allowed) throw forbidden();
    next();
  };
}

/** Narrows `req.ctx` for handlers mounted behind requireAuth. */
export function tenantContext(req: Request): TenantContext {
  if (!req.ctx) throw unauthorized();
  return req.ctx;
}

export function dbContext(ctx: TenantContext) {
  return { tenantId: ctx.tenantId, userId: ctx.userId };
}
