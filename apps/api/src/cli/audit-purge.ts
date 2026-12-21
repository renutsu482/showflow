/**
 * Deletes audit entries older than AUDIT_RETENTION_MONTHS (default 12).
 * Meant to run daily; it is scheduled as a background job once pg-boss is added.
 */
import { purgeAuditLogs } from '../audit/audit.js';
import { parseEnv } from '../env.js';
import { openOwnerDb, runCli } from './shared.js';

runCli(async () => {
  const env = parseEnv();
  const owner = openOwnerDb();
  try {
    const deleted = await purgeAuditLogs(owner.db, env.AUDIT_RETENTION_MONTHS);
    console.log(
      `Deleted ${deleted} audit entries older than ${env.AUDIT_RETENTION_MONTHS} months.`,
    );
  } finally {
    await owner.close();
  }
});
