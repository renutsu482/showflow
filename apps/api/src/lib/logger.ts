import { randomUUID } from 'node:crypto';

import { pino, type DestinationStream, type Logger } from 'pino';
import { pinoHttp, type HttpLogger } from 'pino-http';

import { withoutValues } from './safe-error.js';

const SENSITIVE_KEYS = [
  'password',
  'newPassword',
  'currentPassword',
  'passwordHash',
  'token',
  'email',
  'phone',
];

/** Redaction paths: sensitive keys at the top level and up to three levels deep. */
export const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  ...SENSITIVE_KEYS.flatMap((key) => [key, `*.${key}`, `*.*.${key}`, `*.*.*.${key}`]),
];

/** Redaction works on keys only, so values inside error messages are removed here. */
const serializeError = (err: unknown) => {
  // pino-http hands over an error that is serialized already, with the original in `raw`.
  const original = (err as { raw?: unknown } | null | undefined)?.raw ?? err;
  return pino.stdSerializers.err(withoutValues(original) as Error);
};

export function createLogger(
  options: { level: string; pretty?: boolean },
  stream?: DestinationStream,
): Logger {
  const config = {
    level: options.level,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    serializers: { err: serializeError },
  };
  if (stream) return pino(config, stream);
  return pino({
    ...config,
    ...(options.pretty
      ? { transport: { target: 'pino-pretty', options: { translateTime: 'SYS:standard' } } }
      : {}),
  });
}

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * Request logging. Every line logged through `req.log` carries `reqId`; the id
 * is taken from a well-formed incoming X-Request-Id header or generated, and is
 * echoed back in the response header.
 */
export function createHttpLogger(logger: Logger): HttpLogger {
  return pinoHttp({
    logger,
    // Binds `reqId` to req.log, so every line logged during the request has it.
    quietReqLogger: true,
    genReqId: (req, res) => {
      const incoming = req.headers['x-request-id'];
      const id =
        typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    customLogLevel: (_req, res, err) => {
      if (err || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return 'info';
    },
    serializers: {
      err: serializeError,
      // Only method and path; query strings may carry tokens.
      req: (req: { id: unknown; method: string; url: string }) => ({
        id: req.id,
        method: req.method,
        path: req.url.split('?')[0],
      }),
    },
  });
}
