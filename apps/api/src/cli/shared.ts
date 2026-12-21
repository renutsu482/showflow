import { createDb } from '../db/client.js';
import { requireVar } from '../env.js';

/** Opens a connection as the table-owning migration role. */
export function openOwnerDb() {
  return createDb(requireVar('DATABASE_MIGRATION_URL'), { max: 2 });
}

/** Runs a CLI entry point with uniform error output and exit codes. */
export function runCli(main: () => Promise<void>): void {
  main().then(
    () => process.exit(0),
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
}
