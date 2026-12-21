/**
 * Development only: drops and recreates the public schema, then applies all
 * migrations. Run `db:seed` afterwards for demo data.
 */
import { sql } from 'drizzle-orm';

import { runMigrations } from '../db/migrate.js';
import { requireVar } from '../env.js';
import { openOwnerDb, runCli } from './shared.js';

runCli(async () => {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to reset a production database.');
  }
  const owner = openOwnerDb();
  try {
    await owner.db.execute(sql`drop schema if exists public cascade`);
    await owner.db.execute(sql`drop schema if exists drizzle cascade`);
    await owner.db.execute(sql`create schema public`);
  } finally {
    await owner.close();
  }
  await runMigrations(requireVar('DATABASE_MIGRATION_URL'));
  console.log('Database reset and migrated.');
});
