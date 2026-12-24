/**
 * Sends webhook deliveries. The attempts are planned here and not by the queue: a failed
 * call is an expected result, and its retries reach over hours.
 */
import { CONSENT_KINDS, type ConsentKind } from '@showflow/shared';
import { and, eq, gt, isNotNull, lt } from 'drizzle-orm';

import { withContext, type Database, type Transaction } from '../db/client.js';
import {
  forms,
  leadConsents,
  leads,
  locations,
  tenants,
  webhookDeliveries,
  webhooks,
} from '../db/schema.js';
import type { WorkerDeps } from '../jobs/handlers.js';
import { owners } from '../notify/recipients.js';
import { QUEUES, type WebhookJob } from '../jobs/queue.js';
import { webhookFailedEmail } from '../mail/templates.js';
import { sampleLead, webhookPayload, type PayloadSource } from './payload.js';
import { BlockedAddressError, WebhookTimeoutError } from './post.js';
import { signature, webhookSecret } from './sign.js';

/** Pauses after the first, second, ... failed attempt; about 8.5 hours in total. */
export const RETRY_MINUTES = [1, 5, 30, 120, 360] as const;
const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;

/** Longer than a call can take. If the worker dies meanwhile, the sweep tries again. */
const CLAIM_MS = 2 * 60_000;
/** The first due time comes from the database, whose clock may differ from the worker's. */
const CLOCK_SKEW_MS = 10_000;
const KEEP_DAYS = 30;
/** An outage is over when no delivery has failed for this long. */
const OUTAGE_MS = 24 * 3_600_000;

type Lead = typeof leads.$inferSelect;

async function payloadSource(tx: Transaction, lead: Lead): Promise<PayloadSource> {
  const [location] = lead.locationId
    ? await tx
        .select({ id: locations.id, name: locations.name })
        .from(locations)
        .where(eq(locations.id, lead.locationId))
        .limit(1)
    : [];
  const rows = await tx
    .select({ kind: leadConsents.kind, granted: leadConsents.granted })
    .from(leadConsents)
    .where(eq(leadConsents.leadId, lead.id));
  const consents = Object.fromEntries(
    CONSENT_KINDS.map((kind) => [kind, rows.some((r) => r.kind === kind && r.granted)]),
  ) as Record<ConsentKind, boolean>;
  return { lead, location: location ?? null, consents };
}

/**
 * Emails the owners that a request was not delivered, once per outage. Best effort: the
 * failure also shows in the form's webhooks tab.
 */
async function reportFailure(deps: WorkerDeps, job: WebhookJob): Promise<void> {
  try {
    const mails = await withContext(deps.db, { tenantId: job.tenantId }, async (tx) => {
      const [failed] = await tx
        .select({
          webhookId: webhooks.id,
          webhookName: webhooks.name,
          formId: forms.id,
          formName: forms.name,
          tenantName: tenants.name,
          finishedAt: webhookDeliveries.finishedAt,
        })
        .from(webhookDeliveries)
        .innerJoin(webhooks, eq(webhooks.id, webhookDeliveries.webhookId))
        .innerJoin(forms, eq(forms.id, webhooks.formId))
        .innerJoin(tenants, eq(tenants.id, webhookDeliveries.tenantId))
        .where(
          and(
            eq(webhookDeliveries.id, job.deliveryId),
            eq(webhookDeliveries.status, 'failed'),
            // Not for tests: whoever sent one sees the result.
            isNotNull(webhookDeliveries.leadId),
          ),
        )
        .limit(1);
      if (!failed?.finishedAt) return [];
      const [earlier] = await tx
        .select({ id: webhookDeliveries.id })
        .from(webhookDeliveries)
        .where(
          and(
            eq(webhookDeliveries.webhookId, failed.webhookId),
            eq(webhookDeliveries.status, 'failed'),
            isNotNull(webhookDeliveries.leadId),
            lt(webhookDeliveries.finishedAt, failed.finishedAt),
            gt(webhookDeliveries.finishedAt, new Date(failed.finishedAt.getTime() - OUTAGE_MS)),
          ),
        )
        .limit(1);
      if (earlier) return [];
      const url = new URL(`/settings/forms/${failed.formId}`, deps.env.APP_BASE_URL).href;
      return (await owners(tx, job.tenantId)).map(({ email, locale }) =>
        webhookFailedEmail({ ...failed, to: email, locale, url }),
      );
    });
    for (const mail of mails) await deps.mailer.send(mail);
  } catch (err) {
    deps.logger.error({ err, deliveryId: job.deliveryId }, 'could not report failed webhook');
  }
}

/**
 * Reserves the delivery for this attempt and builds the request; null if nothing is to do,
 * 'failed' if it was given up.
 */
async function claim(deps: WorkerDeps, job: WebhookJob, at: Date) {
  return withContext(deps.db, { tenantId: job.tenantId }, async (tx) => {
    const [delivery] = await tx
      .select()
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.id, job.deliveryId))
      .for('update')
      .limit(1);
    if (!delivery || delivery.status !== 'queued') return null;
    if (delivery.nextAttemptAt.getTime() > at.getTime() + CLOCK_SKEW_MS) return null;

    const finish = async (status: 'cancelled' | 'failed') => {
      await tx
        .update(webhookDeliveries)
        .set({ status, finishedAt: at })
        .where(eq(webhookDeliveries.id, delivery.id));
      return status === 'failed' ? ('failed' as const) : null;
    };
    // Only after a worker died during the last attempt.
    if (delivery.attempts >= MAX_ATTEMPTS) return finish('failed');

    const [target] = await tx
      .select({
        id: webhooks.id,
        url: webhooks.url,
        active: webhooks.active,
        secretVersion: webhooks.secretVersion,
        form: { id: forms.id, name: forms.name, fields: forms.fields },
      })
      .from(webhooks)
      .innerJoin(forms, eq(forms.id, webhooks.formId))
      .where(eq(webhooks.id, delivery.webhookId))
      .limit(1);
    if (!target) return null;

    let source: PayloadSource;
    if (delivery.leadId) {
      const [lead] = await tx.select().from(leads).where(eq(leads.id, delivery.leadId)).limit(1);
      if (!lead || lead.anonymizedAt || !target.active) return finish('cancelled');
      source = await payloadSource(tx, lead);
    } else {
      source = sampleLead(target.form.fields);
    }

    const attempt = delivery.attempts + 1;
    await tx
      .update(webhookDeliveries)
      .set({ attempts: attempt, nextAttemptAt: new Date(at.getTime() + CLAIM_MS) })
      .where(eq(webhookDeliveries.id, delivery.id));

    const body = JSON.stringify(webhookPayload(delivery, target.form, source));
    const secret = webhookSecret(deps.env.WEBHOOK_SIGNING_KEY, target.id, target.secretVersion);
    return {
      attempt,
      url: target.url,
      body,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Showflow-Webhook/1',
        'X-Showflow-Delivery': delivery.id,
        'X-Showflow-Signature': signature(secret, Math.floor(at.getTime() / 1000), body),
      },
    };
  });
}

function errorCode(err: unknown): string {
  if (err instanceof BlockedAddressError) return 'blocked_address';
  if (err instanceof WebhookTimeoutError) return 'timeout';
  return 'connection_failed';
}

export async function deliverWebhook(deps: WorkerDeps, job: WebhookJob): Promise<void> {
  const now = () => (deps.now ? deps.now() : new Date());
  const call = await claim(deps, job, now());
  if (!call) return;
  if (call === 'failed') {
    await reportFailure(deps, job);
    return;
  }

  let responseStatus: number | null = null;
  let error: string | null;
  try {
    responseStatus = (await deps.postWebhook(call.url, call.body, call.headers)).status;
    error = responseStatus >= 200 && responseStatus < 300 ? null : `http_${responseStatus}`;
  } catch (err) {
    error = errorCode(err);
  }

  const at = now();
  const pause = error === 'blocked_address' ? undefined : RETRY_MINUTES[call.attempt - 1];
  const nextAttemptAt =
    error !== null && pause !== undefined ? new Date(at.getTime() + pause * 60_000) : null;
  await withContext(deps.db, { tenantId: job.tenantId }, (tx) =>
    tx
      .update(webhookDeliveries)
      .set({
        responseStatus,
        lastError: error,
        ...(nextAttemptAt
          ? { nextAttemptAt }
          : { status: error === null ? ('sent' as const) : ('failed' as const), finishedAt: at }),
      })
      .where(and(eq(webhookDeliveries.id, job.deliveryId), eq(webhookDeliveries.status, 'queued'))),
  );
  if (error !== null) {
    // Ids and the code only: address and content are confidential.
    deps.logger.warn(
      { deliveryId: job.deliveryId, attempt: call.attempt, error, final: !nextAttemptAt },
      'webhook delivery failed',
    );
  }
  if (nextAttemptAt) {
    await deps.jobs.send(QUEUES.webhook, job, {
      startAfter: nextAttemptAt,
      singletonKey: job.deliveryId,
    });
  } else if (error !== null) {
    await reportFailure(deps, job);
  }
}

/** Deletes old finished deliveries. Runs as the migration role, like the audit log purge. */
export async function purgeWebhookDeliveries(ownerDb: Database, now = new Date()): Promise<number> {
  const deleted = await ownerDb
    .delete(webhookDeliveries)
    .where(lt(webhookDeliveries.finishedAt, new Date(now.getTime() - KEEP_DAYS * 86_400_000)))
    .returning({ id: webhookDeliveries.id });
  return deleted.length;
}
