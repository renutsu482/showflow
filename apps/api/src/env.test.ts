import { describe, expect, it } from 'vitest';

import { parseEnv } from './env.js';

const base = { DATABASE_URL: 'postgres://app:app@localhost:5432/showflow' };

describe('parseEnv', () => {
  it('applies defaults', () => {
    const env = parseEnv(base);
    expect(env).toMatchObject({
      NODE_ENV: 'development',
      HOST: '0.0.0.0',
      PORT: 3001,
      APP_VERSION: 'dev',
      COOKIE_SECURE: true,
      SESSION_IDLE_DAYS: 7,
      SESSION_ABSOLUTE_DAYS: 30,
      AUDIT_RETENTION_MONTHS: 12,
      ALLOWED_ORIGINS: ['http://localhost:5173'],
    });
  });

  it('requires DATABASE_URL', () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  it('coerces numbers and booleans', () => {
    const env = parseEnv({
      ...base,
      PORT: '4000',
      COOKIE_SECURE: 'false',
      AUDIT_RETENTION_MONTHS: '6',
    });
    expect(env.PORT).toBe(4000);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.AUDIT_RETENTION_MONTHS).toBe(6);
  });

  it('treats empty strings as unset', () => {
    expect(parseEnv({ ...base, PORT: '' }).PORT).toBe(3001);
  });

  it('parses ALLOWED_ORIGINS as a list', () => {
    const env = parseEnv({ ...base, ALLOWED_ORIGINS: 'https://a.example, https://b.example' });
    expect(env.ALLOWED_ORIGINS).toEqual(['https://a.example', 'https://b.example']);
  });

  it('rejects an invalid PORT', () => {
    expect(() => parseEnv({ ...base, PORT: 'abc' })).toThrow(/PORT/);
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => parseEnv({ ...base, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });
});
