import { Writable } from 'node:stream';

import express from 'express';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createHttpLogger, REDACT_PATHS } from './logger.js';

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
  const logger = pino(
    { level: 'info', redact: { paths: REDACT_PATHS, censor: '[redacted]' } },
    stream,
  );
  return { logger, lines };
}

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
