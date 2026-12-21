import { sql } from 'drizzle-orm';
import { Router } from 'express';

import type { Database } from '../db/client.js';

export interface HealthResponse {
  status: 'ok';
  version: string;
  uptime: number;
}

/** Liveness probe: answers without touching dependencies. */
export function healthRouter(options: { version: string }): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    const body: HealthResponse = {
      status: 'ok',
      version: options.version,
      uptime: Math.round(process.uptime()),
    };
    res.set('Cache-Control', 'no-store').json(body);
  });

  return router;
}

/** Readiness probe: checks that the database answers. */
export function readyRouter(db: Database): Router {
  const router = Router();

  router.get('/ready', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await db.execute(sql`select 1`);
      res.json({ status: 'ok' });
    } catch (err) {
      req.log.warn({ err }, 'readiness check failed');
      res.status(503).json({ status: 'unavailable' });
    }
  });

  return router;
}
