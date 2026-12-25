/**
 * Worker process: runs the lead notification and webhook jobs. Start it next to the API
 * (`pnpm worker`, or `pnpm dev` in development); several instances can run in parallel.
 */
import { createDb } from './db/client.js';
import { parseEnv, warnAboutInsecureKey } from './env.js';
import { queueFollowUpDigests, sendFollowUpDigest } from './jobs/follow-up-digest.js';
import {
  dispatchLead,
  escalateLead,
  queueReminders,
  sendNotification,
  sweep,
  type WorkerDeps,
} from './jobs/handlers.js';
import {
  createBoss,
  createPgBossQueue,
  QUEUES,
  type JobPayloads,
  type QueueName,
} from './jobs/queue.js';
import { createLogger } from './lib/logger.js';
import { withoutValues } from './lib/safe-error.js';
import { createMailer } from './mail/mailer.js';
import { createConsoleSms, createSevenSms } from './sms/provider.js';
import { deliverWebhook } from './webhooks/deliver.js';
import { createWebhookPost } from './webhooks/post.js';

const env = parseEnv();
const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.NODE_ENV === 'development' });
warnAboutInsecureKey(env, logger);
const dbHandle = createDb(env.DATABASE_URL, { max: env.WORKER_CONCURRENCY + 2 });
const boss = createBoss(env.DATABASE_URL, { worker: true });
boss.on('error', (err) => logger.error({ err }, 'job queue error'));
await boss.start();

const deps: WorkerDeps = {
  env,
  db: dbHandle.db,
  mailer: createMailer(env, logger),
  sms:
    env.SMS_PROVIDER === 'seven'
      ? createSevenSms(env.SEVEN_API_KEY!, env.SMS_SENDER)
      : createConsoleSms(logger, env.SMS_SENDER),
  jobs: createPgBossQueue(boss),
  postWebhook: createWebhookPost(),
  logger,
};

async function work<N extends QueueName>(
  name: N,
  handler: (data: JobPayloads[N]) => Promise<unknown>,
): Promise<void> {
  await boss.work<JobPayloads[N]>(
    name,
    { batchSize: 1, localConcurrency: env.WORKER_CONCURRENCY },
    async ([job]) => {
      if (!job) return;
      try {
        await handler(job.data);
      } catch (err) {
        logger.error({ err, queue: name, jobId: job.id }, 'job failed');
        // The queue stores the error with the job.
        throw withoutValues(err);
      }
    },
  );
}

await work(QUEUES.dispatch, (data) => dispatchLead(deps, data));
await work(QUEUES.escalate, (data) => escalateLead(deps, data));
await work(QUEUES.send, (data) => sendNotification(deps, data));
await work(QUEUES.webhook, (data) => deliverWebhook(deps, data));
await work(QUEUES.followUpDigest, (data) => sendFollowUpDigest(deps, data));
await work(QUEUES.sweep, async () => {
  const queued = await sweep(deps);
  if (queued > 0) logger.warn({ queued }, 'sweep queued overdue jobs');
  await queueReminders(deps);
  await queueFollowUpDigests(deps);
});
await boss.schedule(QUEUES.sweep, '* * * * *');

logger.info(`worker started (${env.NODE_ENV}), concurrency ${env.WORKER_CONCURRENCY}`);

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  logger.info(`received ${signal}, stopping worker`);
  await boss.stop({ graceful: true, timeout: 20_000 }).catch(() => undefined);
  await dbHandle.close();
  process.exit(0);
}

process.on('SIGINT', (signal) => void shutdown(signal));
process.on('SIGTERM', (signal) => void shutdown(signal));
