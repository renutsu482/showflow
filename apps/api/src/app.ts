import express, { type Express } from 'express';

import type { Env } from './env.js';
import { healthRouter } from './routes/health.js';

export function createApp(env: Pick<Env, 'APP_VERSION'>): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.use(healthRouter({ version: env.APP_VERSION }));

  return app;
}
