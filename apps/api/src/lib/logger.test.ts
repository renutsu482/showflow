import { Writable } from 'node:stream';

import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import express from 'express';
import type { Pool } from 'pg';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createHttpLogger, createLogger } from './logger.js';
import { withoutValues } from './safe-error.js';

function capture() {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, done) {
      for (const line of chunk.toString().split('\n').filter(Boolean)) {
        lines.push(JSON.parse(line) as Record<string, unknown>);
      }
      done();
    },
  });
  return { logger: createLogger({ level: 'info' }, stream), lines };
}

/** What Drizzle throws when the database refuses the query. */
async function failedQuery(cause: Error): Promise<unknown> {
  const client = { query: () => Promise.reject(cause) } as unknown as Pool;
  return drizzle({ client })
    .execute(sql`insert into leads (name, answers) values (${'Anna Schmidt'}, ${'hidden-42'})`)
    .then(
      () => undefined,
      (err: unknown) => err,
    );
}
const refused = () =>
  Object.assign(new Error('invalid input syntax: "Anna Schmidt"'), {
    severity: 'ERROR',
    code: '22P02',
    table: 'leads',
    detail: 'Failing row contains (Anna Schmidt, hidden-42).',
  });

describe('logging', () => {
  it('redacts passwords, emails, phones, cookies and authorization headers', () => {
    const { logger, lines } = capture();
    logger.info(
      {
        password: 'p1',
        email: 'a@example.com',
        user: { email: 'b@example.com', phone: '+49 30 1234567', name: 'Anna' },
        body: { nested: { password: 'p2' } },
      },
      'test',
    );
    const out = JSON.stringify(lines);
    for (const secret of ['p1', 'p2', 'a@example.com', 'b@example.com', '+49 30 1234567']) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain('Anna');
  });

  it('logs failed queries without their values', async () => {
    const { logger, lines } = capture();
    const err = await failedQuery(refused());
    const app = express();
    app.use(createHttpLogger(logger));
    app.get('/x', (req, res) => {
      req.log.error({ err }, 'unhandled error');
      res.status(500).end();
    });
    await request(app).get('/x');
    logger.error({ err: new Error('job', { cause: err }) }, 'job failed');
    logger.error({ err: refused() }, 'job failed');

    const out = JSON.stringify(lines);
    expect(out).not.toMatch(/Anna|hidden-42/);
    expect(out).toContain('insert into leads (name, answers) values ($1, $2)');
    expect(out.match(/22P02, leads/g)!.length).toBeGreaterThanOrEqual(3);
    expect(out).toContain('logger.test');
  });

  it('keeps the reason of a lost connection and leaves other errors alone', async () => {
    const err = withoutValues(await failedQuery(new Error('connect ECONNREFUSED'))) as Error;
    expect(err.message).toContain('connect ECONNREFUSED');
    expect(`${err.message}${err.stack}`).not.toMatch(/Anna|hidden-42/);
    const other = new Error('mail server is down');
    expect(withoutValues(other)).toBe(other);
  });

  it('puts the request id on every request log line and redacts headers', async () => {
    const { logger, lines } = capture();
    const app = express();
    app.use(createHttpLogger(logger));
    app.get('/x', (req, res) => {
      req.log.info({ email: 'c@example.com' }, 'handler line');
      res.json({ ok: true });
    });

    await request(app)
      .get('/x?token=secret-token')
      .set('X-Request-Id', 'req-1')
      .set('Cookie', 'sf_session=secret-cookie')
      .set('Authorization', 'Bearer secret-auth');

    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const line of lines) {
      expect(line.reqId).toBe('req-1');
    }
    const out = JSON.stringify(lines);
    for (const secret of ['secret-cookie', 'secret-auth', 'secret-token', 'c@example.com']) {
      expect(out).not.toContain(secret);
    }
  });
});
