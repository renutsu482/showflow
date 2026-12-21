import { runMigrations } from '../db/migrate.js';
import { requireVar } from '../env.js';
import { runCli } from './shared.js';

runCli(async () => {
  await runMigrations(requireVar('DATABASE_MIGRATION_URL'));
  console.log('Migrations applied.');
});
