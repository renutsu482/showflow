import { uuidSchema } from '@showflow/shared';
import type { Request } from 'express';
import { rateLimit, type RateLimitRequestHandler } from 'express-rate-limit';

import { notFound } from './errors.js';

/** Parses a route id; malformed ids are treated as unknown resources. */
export function parseId(value: unknown): string {
  const result = uuidSchema.safeParse(value);
  if (!result.success) throw notFound();
  return result.data;
}

/** Postgres error code of a driver error, also when wrapped by drizzle. */
export function pgErrorCode(err: unknown): string | undefined {
  let current: unknown = err;
  for (let i = 0; i < 3 && current; i++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

export const isUniqueViolation = (err: unknown) => pgErrorCode(err) === '23505';
export const isForeignKeyViolation = (err: unknown) => pgErrorCode(err) === '23503';

/**
 * In-memory rate limiter keyed by client IP. Each app instance has its own
 * store; a shared store is needed once the API runs on more than one instance.
 */
export function limiter(options: {
  windowMinutes: number;
  limit: number;
  /** Groups requests by something other than the client IP. */
  keyGenerator?: (req: Request) => string;
}): RateLimitRequestHandler {
  return rateLimit({
    windowMs: options.windowMinutes * 60 * 1000,
    limit: options.limit,
    ...(options.keyGenerator ? { keyGenerator: options.keyGenerator } : {}),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res
        .status(429)
        .json({ error: { code: 'rate_limited', message: 'Too many requests, try again later' } });
    },
  });
}
