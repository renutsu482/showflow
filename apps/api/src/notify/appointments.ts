import type { NotificationKind } from '@showflow/shared';

import type { Transaction } from '../db/client.js';
import { notifications, type leads } from '../db/schema.js';
import { QUEUES } from '../jobs/queue.js';
import type { AppDeps } from '../types.js';

/** A customer email about the appointment, sent by the worker. */
export async function queueCustomerMessage(
  tx: Transaction,
  lead: Pick<typeof leads.$inferSelect, 'id' | 'tenantId' | 'email'>,
  appointmentId: string,
  kind: NotificationKind,
): Promise<{ id: string } | null> {
  if (!lead.email) return null;
  const [row] = await tx
    .insert(notifications)
    .values({
      tenantId: lead.tenantId,
      leadId: lead.id,
      appointmentId,
      kind,
      channel: 'email',
      recipientUserId: null,
      recipientAddress: lead.email,
    })
    .returning({ id: notifications.id });
  return row ?? null;
}

/** Hands stored notifications to the worker, after the transaction. */
export async function sendQueued(
  deps: AppDeps,
  tenantId: string,
  notificationIds: Array<string | undefined>,
): Promise<void> {
  for (const notificationId of notificationIds) {
    if (!notificationId) continue;
    try {
      await deps.jobs.send(
        QUEUES.send,
        { tenantId, notificationId },
        { singletonKey: notificationId },
      );
    } catch (err) {
      // The sweep queues it within minutes.
      deps.logger.error({ err, notificationId }, 'failed to queue notification');
    }
  }
}
