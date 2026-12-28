import { canManageWebhooks, codeIssues, formCodeBodySchema } from '@showflow/shared';
import { and, eq } from 'drizzle-orm';
import express, { Router, type RequestHandler } from 'express';

import { writeAudit } from '../audit/audit.js';
import { withContext, type Transaction } from '../db/client.js';
import { forms } from '../db/schema.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { parseId } from '../lib/http.js';
import { dbContext, requireAuth, tenantContext } from '../middleware/auth.js';
import type { AppDeps } from '../types.js';

/** Its body is larger than the app's limit, see app.ts. */
export const FORM_CODE_PATH = /^\/forms\/[^/]+\/code\/?$/i;

/** The code sees everything visitors type, so it needs the same rights as webhooks. */
export const manageCode: RequestHandler = (req, res, next) => {
  if (!canManageWebhooks(tenantContext(req).role)) throw forbidden();
  res.setHeader('Cache-Control', 'no-store');
  next();
};

export function assertComplete(code: string): void {
  if (codeIssues(code).length > 0) {
    throw conflict('code_incomplete', 'The code does not send requests or lacks the consents');
  }
}

/** The form with its code, locked: code and "active" are checked against each other. */
export async function lockForm(tx: Transaction, tenantId: string, id: string) {
  const [form] = await tx
    .select({ name: forms.name, active: forms.active, code: forms.customCode })
    .from(forms)
    .where(and(eq(forms.tenantId, tenantId), eq(forms.id, id)))
    .for('update')
    .limit(1);
  if (!form) throw notFound();
  return form;
}

/** Code of a custom form. The other form routes never contain it, only `custom: true`. */
export function formCodeRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();
  const auth = requireAuth(deps);

  router.get('/forms/:id/code', auth, manageCode, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const [form] = await withContext(db, dbContext(ctx), (tx) =>
      tx
        .select({ code: forms.customCode })
        .from(forms)
        .where(and(eq(forms.tenantId, ctx.tenantId), eq(forms.id, id)))
        .limit(1),
    );
    if (!form || form.code === null) throw notFound();
    res.json({ code: form.code });
  });

  // 1 MB of code can be much longer as JSON, because of escaped characters.
  const body = express.json({ limit: '7mb' });
  router.put('/forms/:id/code', auth, manageCode, body, async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const { code } = formCodeBodySchema.parse(req.body);
    await withContext(db, dbContext(ctx), async (tx) => {
      const form = await lockForm(tx, ctx.tenantId, id);
      if (form.code === null) throw notFound();
      if (form.active) assertComplete(code);
      await tx
        .update(forms)
        .set({ customCode: code })
        .where(and(eq(forms.tenantId, ctx.tenantId), eq(forms.id, id)));
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'form.updated',
        entityType: 'form',
        entityId: id,
        metadata: { name: form.name, fields: ['code'] },
      });
    });
    res.json({ code });
  });

  return router;
}
