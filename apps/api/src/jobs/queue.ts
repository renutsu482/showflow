/**
 * Background jobs on pg-boss (schema "pgboss"). The schema and queues are installed by the
 * migration role in `db:migrate`; the API and the worker connect as the runtime role and
 * only use them.
 */
import { PgBoss } from 'pg-boss';

export const QUEUES = {
  /** Creates the first notifications of a new lead and plans its escalation. */
  dispatch: 'lead-dispatch',
  /** Notifies backup contact and owners when a lead is still not acknowledged. */
  escalate: 'lead-escalate',
  /** Sends one notification (email or SMS). */
  send: 'notification-send',
  /** Sends one webhook delivery. */
  webhook: 'webhook-send',
  /** Morning email to one member about due follow-ups. */
  followUpDigest: 'follow-up-digest',
  /** Safety net: queues jobs that are due but missing, every minute. */
  sweep: 'lead-sweep',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export interface LeadJob {
  tenantId: string;
  leadId: string;
}

export interface NotificationJob {
  tenantId: string;
  notificationId: string;
}

export interface WebhookJob {
  tenantId: string;
  deliveryId: string;
}

export interface FollowUpDigestJob {
  tenantId: string;
  userId: string;
}

export interface JobPayloads {
  'lead-dispatch': LeadJob;
  'lead-escalate': LeadJob;
  'notification-send': NotificationJob;
  'webhook-send': WebhookJob;
  'follow-up-digest': FollowUpDigestJob;
  'lead-sweep': Record<string, never>;
}

export interface SendJobOptions {
  startAfter?: Date;
  /** One active job per key at a time (queues use the singleton policy). */
  singletonKey?: string;
}

export interface JobQueue {
  send<N extends QueueName>(name: N, data: JobPayloads[N], options?: SendJobOptions): Promise<void>;
}

/** Queue settings, applied when the migration installs the queues. */
const QUEUE_OPTIONS = {
  policy: 'singleton',
  retryLimit: 3,
  retryDelay: 30,
  retryBackoff: true,
  retryDelayMax: 600,
  expireInSeconds: 300,
  deleteAfterSeconds: 7 * 24 * 3600,
} as const;

export const PGBOSS_SCHEMA = 'pgboss';

/**
 * Installs or upgrades the pg-boss schema and the queues, then grants the runtime role what
 * it needs. Runs as the migration role.
 */
export async function installJobQueue(connectionString: string): Promise<void> {
  const boss = new PgBoss({
    connectionString,
    schema: PGBOSS_SCHEMA,
    migrate: true,
    supervise: false,
    schedule: false,
    max: 1,
  });
  boss.on('error', () => undefined);
  await boss.start();
  try {
    for (const name of Object.values(QUEUES)) {
      if (await boss.getQueue(name)) {
        // The policy and maximum delay are fixed when a queue is created.
        const { policy: _policy, retryDelayMax: _max, ...updatable } = QUEUE_OPTIONS;
        await boss.updateQueue(name, updatable);
      } else {
        await boss.createQueue(name, QUEUE_OPTIONS);
      }
    }
  } finally {
    await boss.stop({ graceful: false });
  }
}

/** SQL run after installJobQueue: the runtime role may use, but not change, the schema. */
export const JOB_QUEUE_GRANTS = [
  `GRANT USAGE ON SCHEMA ${PGBOSS_SCHEMA} TO showflow_app`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${PGBOSS_SCHEMA} TO showflow_app`,
  `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${PGBOSS_SCHEMA} TO showflow_app`,
  `GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${PGBOSS_SCHEMA} TO showflow_app`,
];

export function createBoss(
  connectionString: string,
  options: { worker: boolean; max?: number },
): PgBoss {
  return new PgBoss({
    connectionString,
    schema: PGBOSS_SCHEMA,
    migrate: false,
    createSchema: false,
    // Maintenance and cron only in the worker process.
    supervise: options.worker,
    schedule: options.worker,
    max: options.max ?? 5,
  });
}

export function createPgBossQueue(boss: PgBoss): JobQueue {
  return {
    async send(name, data, options = {}) {
      await boss.send(name, data, {
        ...(options.startAfter ? { startAfter: options.startAfter } : {}),
        ...(options.singletonKey ? { singletonKey: options.singletonKey } : {}),
      });
    },
  };
}

/** Tests: records jobs instead of queuing them. */
export function createMemoryQueue(): JobQueue & {
  jobs: Array<{ name: QueueName; data: unknown; options: SendJobOptions }>;
} {
  const jobs: Array<{ name: QueueName; data: unknown; options: SendJobOptions }> = [];
  return {
    jobs,
    async send(name, data, options = {}) {
      jobs.push({ name, data, options });
    },
  };
}
