import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

import { installJobQueue, JOB_QUEUE_GRANTS } from '../jobs/queue.js';
import { createDb } from './client.js';

export const MIGRATIONS_FOLDER = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../drizzle',
);

/**
 * Applies all pending migrations, then installs or upgrades the job queue schema.
 * Must run as the table-owning migration role.
 */
export async function runMigrations(connectionString: string): Promise<void> {
  const handle = createDb(connectionString, { max: 1 });
  try {
    await migrate(handle.db, { migrationsFolder: MIGRATIONS_FOLDER });
    await installJobQueue(connectionString);
    for (const statement of JOB_QUEUE_GRANTS) await handle.db.execute(sql.raw(statement));
  } finally {
    await handle.close();
  }
}
