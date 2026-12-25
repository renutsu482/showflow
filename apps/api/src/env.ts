import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const commaList = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.url()));

const DEV_WEBHOOK_KEY = 'insecure-development-webhook-signing-key';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    APP_VERSION: z.string().min(1).default('dev'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),

    /** Runtime connection, as the non-owner role that is subject to RLS. */
    DATABASE_URL: z.url(),

    /** Public URL of the web app; used in email links. */
    APP_BASE_URL: z.url().default('http://localhost:5173'),
    /** Origins allowed to send state-changing requests. Defaults to APP_BASE_URL. */
    ALLOWED_ORIGINS: commaList.optional(),
    /** Express "trust proxy" setting: number of hops, or false. */
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),

    COOKIE_SECURE: booleanString.default(true),
    SESSION_IDLE_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    SESSION_ABSOLUTE_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    INVITATION_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(60),
    AUDIT_RETENTION_MONTHS: z.coerce.number().int().min(1).max(120).default(12),

    MAIL_TRANSPORT: z.enum(['smtp', 'console']).default('smtp'),
    MAIL_FROM: z.string().min(3).default('Showflow <no-reply@showflow.example>'),
    SMTP_HOST: z.string().min(1).default('localhost'),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
    SMTP_SECURE: booleanString.default(false),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),

    /** Public base URL of this API as browsers reach it; used in the embed code. */
    PUBLIC_API_URL: z.url().default('http://localhost:3001'),
    /** Built widget files (loader and form); see apps/widget. */
    WIDGET_ASSETS_DIR: z
      .string()
      .min(1)
      .default(fileURLToPath(new URL('../../widget/dist', import.meta.url))),
    /** Signs the load time of widget forms. Required in production. */
    FORM_TOKEN_SECRET: z.string().min(32).optional(),
    /**
     * The signing secrets of all webhooks are derived from this key; changing it changes
     * them all. Required in production, the same value for API and worker.
     */
    WEBHOOK_SIGNING_KEY: z.string().min(32).optional(),
    /** Submissions faster than this after loading the form are treated as bots. */
    INTAKE_MIN_SUBMIT_SECONDS: z.coerce.number().int().min(0).max(60).default(3),
    /** A loaded form expires after this many hours. */
    INTAKE_MAX_FORM_AGE_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    /** Lead submissions per client IP and 10 minutes. */
    INTAKE_RATE_LIMIT_PER_IP: z.coerce.number().int().min(1).default(10),
    /** Lead submissions per form and hour. */
    INTAKE_RATE_LIMIT_PER_FORM: z.coerce.number().int().min(1).default(300),
    /** A request with the same email or phone within this window is a duplicate. */
    DUPLICATE_WINDOW_DAYS: z.coerce.number().int().min(1).max(3650).default(90),

    /** SMS delivery; "console" only writes to the log. */
    SMS_PROVIDER: z.enum(['console', 'seven']).default('console'),
    SEVEN_API_KEY: z.string().optional(),
    /** Sender name or number shown on the recipient's phone. */
    SMS_SENDER: z.string().min(1).max(11).default('Showflow'),
    /**
     * Active hours in each branch's time zone, [from, to). SMS and the escalation timer only
     * run inside them; email is always sent at once.
     */
    NOTIFY_ACTIVE_FROM_HOUR: z.coerce.number().int().min(0).max(23).default(8),
    NOTIFY_ACTIVE_TO_HOUR: z.coerce.number().int().min(1).max(24).default(20),
    /** How long an acknowledge link in a notification stays valid. */
    ACK_TOKEN_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
    /** Jobs handled in parallel per queue by one worker process. */
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(5),
  })
  .superRefine((env, ctx) => {
    if (env.NOTIFY_ACTIVE_FROM_HOUR >= env.NOTIFY_ACTIVE_TO_HOUR) {
      ctx.addIssue({
        code: 'custom',
        path: ['NOTIFY_ACTIVE_TO_HOUR'],
        message: 'Must be later than NOTIFY_ACTIVE_FROM_HOUR',
      });
    }
    if (env.SMS_PROVIDER === 'seven' && !env.SEVEN_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['SEVEN_API_KEY'],
        message: 'Required with SMS_PROVIDER=seven',
      });
    }
    for (const key of ['FORM_TOKEN_SECRET', 'WEBHOOK_SIGNING_KEY'] as const) {
      if (env.NODE_ENV === 'production' && !env[key]) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'Required in production (at least 32 characters)',
        });
      }
    }
  })
  .transform((env) => ({
    ...env,
    ALLOWED_ORIGINS: env.ALLOWED_ORIGINS ?? [new URL(env.APP_BASE_URL).origin],
    PUBLIC_API_URL: env.PUBLIC_API_URL.replace(/\/+$/, ''),
    // Outside production a random secret is fine: open forms just expire on restart.
    FORM_TOKEN_SECRET: env.FORM_TOKEN_SECRET ?? randomBytes(32).toString('hex'),
    // Not random: API and worker are separate processes and must derive the same secrets.
    WEBHOOK_SIGNING_KEY: env.WEBHOOK_SIGNING_KEY ?? DEV_WEBHOOK_KEY,
  }));

export type Env = z.infer<typeof envSchema>;

/** For a deployment that forgot NODE_ENV=production: the development key is public. */
export function warnAboutInsecureKey(env: Env, logger: { warn: (message: string) => void }) {
  if (env.WEBHOOK_SIGNING_KEY === DEV_WEBHOOK_KEY) {
    logger.warn(
      'WEBHOOK_SIGNING_KEY is not set: webhooks are signed with a public development key',
    );
  }
}

export function parseEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // Treat empty strings like unset values, as .env files often contain `KEY=`.
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ''));
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}

/** Reads a required variable for CLI scripts that do not need the full API env. */
export function requireVar(name: string, source: NodeJS.ProcessEnv = process.env): string {
  const value = source[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return value;
}
