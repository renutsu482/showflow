import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';

import { truncateIp } from '../lib/ip.js';
import { AppError, forbidden } from '../lib/errors.js';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * CSRF defence in addition to SameSite=Lax cookies: state-changing requests
 * that come from a browser must carry an allowed Origin (or Referer).
 * Requests without either header are allowed only if they carry no session
 * cookie (e.g. server-to-server calls, CLI tools).
 */
export function originCheck(allowedOrigins: string[]): RequestHandler {
  const allowed = new Set(allowedOrigins.map((o) => new URL(o).origin));
  return (req, _res, next) => {
    if (!UNSAFE_METHODS.has(req.method)) return next();

    const source = req.get('origin') ?? originOf(req.get('referer'));
    if (source) {
      if (!allowed.has(source)) throw forbidden('Origin not allowed');
      return next();
    }
    if (req.get('cookie')) throw forbidden('Missing Origin header');
    next();
  };
}

function originOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

/** Collects the request metadata stored with audit entries. */
export const auditContextMiddleware: RequestHandler = (req, _res, next) => {
  req.auditContext = {
    ip: truncateIp(req.ip),
    userAgent: req.get('user-agent')?.slice(0, 500) ?? null,
    requestId: typeof req.id === 'string' ? req.id : req.id != null ? String(req.id) : null,
  };
  next();
};

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: 'not_found', message: 'Not found' } });
};

export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'validation_error',
        message: 'Invalid request',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    });
    return;
  }
  if (err instanceof AppError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }
  // body-parser errors (malformed JSON, payload too large) carry a status.
  const status = (err as { status?: unknown }).status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    res.status(status).json({ error: { code: 'bad_request', message: 'Malformed request' } });
    return;
  }
  req.log.error({ err }, 'unhandled error');
  res.status(500).json({ error: { code: 'internal_error', message: 'Internal server error' } });
};
