import { createApp } from './app.js';
import { createDb } from './db/client.js';
import { parseEnv, warnAboutInsecureKey } from './env.js';
import { createBoss, createPgBossQueue } from './jobs/queue.js';
import { createLogger } from './lib/logger.js';
import { createMailer } from './mail/mailer.js';

const env = parseEnv();
const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.NODE_ENV === 'development' });
warnAboutInsecureKey(env, logger);
const dbHandle = createDb(env.DATABASE_URL);
const mailer = createMailer(env, logger);

// The API only queues jobs; the worker process (src/worker.ts) runs them.
const boss = createBoss(env.DATABASE_URL, { worker: false, max: 2 });
boss.on('error', (err) => logger.error({ err }, 'job queue error'));
await boss.start();

const app = createApp({ env, db: dbHandle.db, mailer, logger, jobs: createPgBossQueue(boss) });

const server = app.listen(env.PORT, env.HOST, () => {
  logger.info(`api listening on http://${env.HOST}:${env.PORT} (${env.NODE_ENV})`);
});

function shutdown(signal: NodeJS.Signals): void {
  logger.info(`received ${signal}, shutting down`);
  server.close((err) => {
    void Promise.allSettled([boss.stop(), dbHandle.close()]).finally(() => {
      if (err) {
        logger.error({ err }, 'error while closing server');
        process.exit(1);
      }
      process.exit(0);
    });
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
