import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

import { createApp } from '../app.js';
import { createDb } from '../db/client.js';
import { parseEnv } from '../env.js';
import { createLogger } from '../lib/logger.js';
import { createMemoryMailer } from '../mail/mailer.js';
import { createMemoryQueue } from '../jobs/queue.js';

// The pool connects lazily; these routes never query the database except /ready,
// which is expected to report the unreachable database.
const unreachable = createDb('postgres://nobody:nothing@127.0.0.1:1/none');
const env = parseEnv({
  DATABASE_URL: 'postgres://nobody:nothing@127.0.0.1:1/none',
  APP_VERSION: 'test',
});
const app = createApp({
  env,
  db: unreachable.db,
  mailer: createMemoryMailer(),
  logger: createLogger({ level: 'silent' }),
  jobs: createMemoryQueue(),
});

afterAll(() => unreachable.close());

describe('GET /health', () => {
  it('returns ok with version and uptime', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({ status: 'ok', version: 'test' });
    expect(typeof res.body.uptime).toBe('number');
  });

  it('does not expose the x-powered-by header', async () => {
    const res = await request(app).get('/health');

    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('echoes a well-formed request id and generates one otherwise', async () => {
    const given = await request(app).get('/health').set('X-Request-Id', 'abc-123');
    expect(given.headers['x-request-id']).toBe('abc-123');

    const generated = await request(app).get('/health').set('X-Request-Id', 'bad id with spaces');
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns 404 as JSON for unknown routes', async () => {
    const res = await request(app).get('/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'not_found', message: 'Not found' } });
  });
});

describe('GET /ready', () => {
  it('reports 503 when the database is unreachable', async () => {
    const res = await request(app).get('/ready');
    expect(res.status).toBe(503);
  });
});

describe('protected routes without a database', () => {
  it('rejects unauthenticated requests before touching the database', async () => {
    const res = await request(app).get('/members');
    expect(res.status).toBe(401);
  });

  it('validates input with a structured error', async () => {
    const res = await request(app)
      .post('/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'not-an-email', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('validation_error');
    expect(res.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual([
      'email',
      'password',
    ]);
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(app)
      .post('/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect(res.status).toBe(400);
  });
});
