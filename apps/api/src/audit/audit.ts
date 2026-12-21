import { lt } from 'drizzle-orm';

import type { Database, Executor } from '../db/client.js';
import { auditLogs } from '../db/schema.js';
import type { AuditRequestContext } from '../types.js';

export interface AuditEntry {
  tenantId: string | null;
  actorUserId: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  /** Never put passwords, tokens or other secrets here. */
  metadata?: Record<string, unknown>;
}

/**
 * Appends an audit entry. Pass the transaction of the change being audited so
 * the entry is written atomically with it.
 */
export async function writeAudit(
  executor: Executor,
  request: AuditRequestContext,
  entry: AuditEntry,
): Promise<void> {
  await executor.insert(auditLogs).values({
    tenantId: entry.tenantId,
    actorUserId: entry.actorUserId,
    action: entry.action,
    entityType: entry.entityType ?? null,
    entityId: entry.entityId ?? null,
    metadata: entry.metadata ?? {},
    ip: request.ip,
    userAgent: request.userAgent,
    requestId: request.requestId,
  });
}

export function auditCutoff(retentionMonths: number, now = new Date()): Date {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - retentionMonths);
  return cutoff;
}

/**
 * Deletes entries older than the retention period. Runs as the migration role
 * (the runtime role has no DELETE on audit_logs).
 */
export async function purgeAuditLogs(
  ownerDb: Database,
  retentionMonths: number,
  now = new Date(),
): Promise<number> {
  const deleted = await ownerDb
    .delete(auditLogs)
    .where(lt(auditLogs.createdAt, auditCutoff(retentionMonths, now)))
    .returning({ id: auditLogs.id });
  return deleted.length;
}
