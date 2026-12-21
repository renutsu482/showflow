import { Router } from 'express';

export interface HealthResponse {
  status: 'ok';
  version: string;
  uptime: number;
}

/**
 * Liveness probe. Does not touch the database; a readiness probe
 * that checks dependencies is added together with the database layer.
 */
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
