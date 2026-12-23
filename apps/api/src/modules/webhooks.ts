import {
  canManageWebhooks,
  MAX_WEBHOOKS_PER_FORM,
  updateWebhookBodySchema,
  webhookBodySchema,
} from '@showflow/shared';
import { and, asc, count, desc, eq, inArray } from 'drizzle-orm';
import { Router, type Request, type RequestHandler } from 'express';

import { writeAudit } from '../audit/audit.js';
import { withContext, type Transaction } from '../db/client.js';
import { forms, webhookDeliveries, webhooks } from '../db/schema.js';
import { QUEUES } from '../jobs/queue.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { limiter, parseId } from '../lib/http.js';
import { dbContext, requireAuth, tenantContext } from '../middleware/auth.js';
import type { AppDeps, TenantContext } from '../types.js';
import { webhookSecret } from '../webhooks/sign.js';

const DELIVERIES_SHOWN = 50;

type Webhook = typeof webhooks.$inferSelect;

/** Also for reading: the address itself is often a secret. */
const manage: RequestHandler = (req, res, next) => {
  if (!canManageWebhooks(tenantContext(req).role)) throw forbidden();
  // Most answers contain the signing secret.
  res.setHeader('Cache-Control', 'no-store');
  next();
};

/** Webhooks of a form: every new request is sent to them (see webhooks/deliver.ts). */
export function webhooksRouter(deps: AppDeps): Router {
  const { db, env } = deps;
  const router = Router();
  const auth = requireAuth(deps);

  const toJson = ({ tenantId: _tenant, secretVersion, ...webhook }: Webhook) => ({
    ...webhook,
    secret: webhookSecret(env.WEBHOOK_SIGNING_KEY, webhook.id, secretVersion),
  });

  /** Never with the full address or the secret. */
  const audit = (
    tx: Transaction,
    req: Request,
    ctx: TenantContext,
    action: string,
    webhook: Webhook,
    metadata: Record<string, unknown> = {},
  ) =>
    writeAudit(tx, req.auditContext, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action,
      entityType: 'webhook',
      entityId: webhook.id,
      metadata: { name: webhook.name, host: new URL(webhook.url).host, ...metadata },
    });

  const own = (ctx: TenantContext, id: string) =>
    and(eq(webhooks.tenantId, ctx.tenantId), eq(webhooks.id, id));

  /** Locks the webhook, so changes and tests do not race with its deletion. */
  const findWebhook = async (tx: Transaction, ctx: TenantContext, id: string) => {
    const [webhook] = await tx.select().from(webhooks).where(own(ctx, id)).for('update').limit(1);
    if (!webhook) throw notFound();
    return webhook;
  };

  const selectForm = (tx: Transaction, ctx: TenantContext, id: string) =>
    tx
      .select({ id: forms.id })
      .from(forms)
      .where(and(eq(forms.tenantId, ctx.tenantId), eq(forms.id, id)));

  router.get('/forms/:id/webhooks', auth, manage, async (req, res) => {
    const ctx = tenantContext(req);
    const formId = parseId(req.params.id);
    const { rows, last } = await withContext(db, dbContext(ctx), async (tx) => {
      const [form] = await selectForm(tx, ctx, formId);
      if (!form) throw notFound();
      const rows = await tx
        .select()
        .from(webhooks)
        .where(and(eq(webhooks.tenantId, ctx.tenantId), eq(webhooks.formId, formId)))
        .orderBy(asc(webhooks.createdAt), asc(webhooks.id));
      const last = await tx
        .selectDistinctOn([webhookDeliveries.webhookId], {
          webhookId: webhookDeliveries.webhookId,
          status: webhookDeliveries.status,
          lastError: webhookDeliveries.lastError,
          createdAt: webhookDeliveries.createdAt,
        })
        .from(webhookDeliveries)
        .where(
          and(
            eq(webhookDeliveries.tenantId, ctx.tenantId),
            inArray(
              webhookDeliveries.webhookId,
              rows.map((w) => w.id),
            ),
          ),
        )
        .orderBy(webhookDeliveries.webhookId, desc(webhookDeliveries.createdAt));
      return { rows, last: new Map(last.map(({ webhookId, ...d }) => [webhookId, d])) };
    });
    res.json({
      webhooks: rows.map((w) => ({ ...toJson(w), lastDelivery: last.get(w.id) ?? null })),
    });
  });

  router.post('/forms/:id/webhooks', auth, manage, async (req, res) => {
    const ctx = tenantContext(req);
    const formId = parseId(req.params.id);
    const body = webhookBodySchema.parse(req.body);
    const webhook = await withContext(db, dbContext(ctx), async (tx) => {
      // Locked, so parallel requests cannot exceed the limit.
      const [form] = await selectForm(tx, ctx, formId).for('update');
      if (!form) throw notFound();
      const [existing] = await tx
        .select({ value: count() })
        .from(webhooks)
        .where(and(eq(webhooks.tenantId, ctx.tenantId), eq(webhooks.formId, formId)));
      if ((existing?.value ?? 0) >= MAX_WEBHOOKS_PER_FORM) {
        throw conflict('webhook_limit', 'The form has too many webhooks');
      }
      const [created] = await tx
        .insert(webhooks)
        .values({ tenantId: ctx.tenantId, formId, ...body })
        .returning();
      if (!created) throw new Error('Failed to create webhook');
      await audit(tx, req, ctx, 'webhook.created', created);
      return created;
    });
    res.status(201).json({ webhook: toJson(webhook) });
  });

  router.patch('/webhooks/:id', auth, manage, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const body = updateWebhookBodySchema.parse(req.body);
    const webhook = await withContext(db, dbContext(ctx), async (tx) => {
      const current = await findWebhook(tx, ctx, id);
      if (Object.keys(body).length === 0) return current;
      const [updated] = await tx.update(webhooks).set(body).where(own(ctx, id)).returning();
      if (!updated) throw notFound();
      await audit(tx, req, ctx, 'webhook.updated', updated, { fields: Object.keys(body) });
      return updated;
    });
    res.json({ webhook: toJson(webhook) });
  });

  router.delete('/webhooks/:id', auth, manage, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    await withContext(db, dbContext(ctx), async (tx) => {
      const webhook = await findWebhook(tx, ctx, id);
      await tx.delete(webhooks).where(own(ctx, id));
      await audit(tx, req, ctx, 'webhook.deleted', webhook);
    });
    res.status(204).end();
  });

  router.post('/webhooks/:id/rotate-secret', auth, manage, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const webhook = await withContext(db, dbContext(ctx), async (tx) => {
      const current = await findWebhook(tx, ctx, id);
      const [updated] = await tx
        .update(webhooks)
        .set({ secretVersion: current.secretVersion + 1 })
        .where(own(ctx, id))
        .returning();
      if (!updated) throw notFound();
      await audit(tx, req, ctx, 'webhook.secret_rotated', updated);
      return updated;
    });
    res.json({ webhook: toJson(webhook) });
  });

  const testLimit = limiter({
    windowMinutes: 10,
    limit: 10,
    keyGenerator: (req) => `webhook-test:${tenantContext(req).userId}`,
  });

  /** Sends fictional data through the worker, also while the webhook is switched off. */
  router.post('/webhooks/:id/test', auth, manage, testLimit, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const delivery = await withContext(db, dbContext(ctx), async (tx) => {
      await findWebhook(tx, ctx, id);
      const [created] = await tx
        .insert(webhookDeliveries)
        .values({ tenantId: ctx.tenantId, webhookId: id })
        .returning({ id: webhookDeliveries.id });
      if (!created) throw new Error('Failed to create delivery');
      return created;
    });
    try {
      await deps.jobs.send(
        QUEUES.webhook,
        { tenantId: ctx.tenantId, deliveryId: delivery.id },
        { singletonKey: delivery.id },
      );
    } catch (err) {
      // The sweep queues it within minutes.
      req.log.error({ err, deliveryId: delivery.id }, 'could not queue webhook test');
    }
    res.status(202).json({ deliveryId: delivery.id });
  });

  router.get('/webhooks/:id/deliveries', auth, manage, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const deliveries = await withContext(db, dbContext(ctx), async (tx) => {
      const [webhook] = await tx.select({ id: webhooks.id }).from(webhooks).where(own(ctx, id));
      if (!webhook) throw notFound();
      return tx
        .select({
          id: webhookDeliveries.id,
          leadId: webhookDeliveries.leadId,
          status: webhookDeliveries.status,
          attempts: webhookDeliveries.attempts,
          nextAttemptAt: webhookDeliveries.nextAttemptAt,
          responseStatus: webhookDeliveries.responseStatus,
          lastError: webhookDeliveries.lastError,
          createdAt: webhookDeliveries.createdAt,
          finishedAt: webhookDeliveries.finishedAt,
        })
        .from(webhookDeliveries)
        .where(
          and(eq(webhookDeliveries.tenantId, ctx.tenantId), eq(webhookDeliveries.webhookId, id)),
        )
        .orderBy(desc(webhookDeliveries.createdAt), desc(webhookDeliveries.id))
        .limit(DELIVERIES_SHOWN);
    });
    res.json({ deliveries });
  });

  return router;
}
