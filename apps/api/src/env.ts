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
  })
  .transform((env) => ({
    ...env,
    ALLOWED_ORIGINS: env.ALLOWED_ORIGINS ?? [new URL(env.APP_BASE_URL).origin],
  }));

export type Env = z.infer<typeof envSchema>;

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
