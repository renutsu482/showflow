/**
 * Deletes audit entries older than AUDIT_RETENTION_MONTHS (default 12) and webhook
 * deliveries that finished more than 30 days ago.
 * Meant to run daily; it is scheduled as a background job once pg-boss is added.
 */
import { purgeAuditLogs } from '../audit/audit.js';
import { parseEnv } from '../env.js';
import { purgeWebhookDeliveries } from '../webhooks/deliver.js';
import { openOwnerDb, runCli } from './shared.js';

runCli(async () => {
  const env = parseEnv();
  const owner = openOwnerDb();
  try {
    const deleted = await purgeAuditLogs(owner.db, env.AUDIT_RETENTION_MONTHS);
    console.log(
      `Deleted ${deleted} audit entries older than ${env.AUDIT_RETENTION_MONTHS} months.`,
    );
    console.log(`Deleted ${await purgeWebhookDeliveries(owner.db)} old webhook deliveries.`);
  } finally {
    await owner.close();
  }
});
