import { randomBytes } from 'node:crypto';

import { formBodySchema, updateFormBodySchema, type FormBody } from '@showflow/shared';
import { and, asc, eq } from 'drizzle-orm';
import { Router } from 'express';

import { writeAudit } from '../audit/audit.js';
import { withContext } from '../db/client.js';
import { forms } from '../db/schema.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { isForeignKeyViolation, isUniqueViolation, parseId } from '../lib/http.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import type { AppDeps } from '../types.js';

const nameTaken = () => conflict('name_taken', 'A form with this name already exists');

/** An enabled "interest" field without options would be an empty select in the widget. */
function assertInterestOptions(form: Pick<FormBody, 'fields' | 'interestOptions'>): void {
  if (form.fields.interest.enabled && form.interestOptions.length === 0) {
    throw badRequest('interest_options_required', 'The interest field needs at least one option');
  }
}

/** Public, unguessable form identifier for the embed code (not a secret). */
export const generatePublicKey = () => randomBytes(12).toString('base64url');

/**
 * Widget forms of the tenant. Only a form without requests can be
 * deleted, the others are deactivated: leads keep the form they came from.
 */
export function formsRouter(deps: AppDeps): Router {
  const { db, env } = deps;
  const router = Router();
  const auth = requireAuth(deps);
  const embed = { scriptUrl: `${env.PUBLIC_API_URL}/widget.js` };

  router.get('/forms', auth, requirePermission(['forms', 'view']), async (req, res) => {
    const ctx = tenantContext(req);
    const rows = await withContext(db, dbContext(ctx), (tx) =>
      tx.select().from(forms).where(eq(forms.tenantId, ctx.tenantId)).orderBy(asc(forms.name)),
    );
    res.json({ forms: rows, embed });
  });

  router.post('/forms', auth, requirePermission(['forms', 'edit']), async (req, res) => {
    const ctx = tenantContext(req);
    const body = formBodySchema.parse(req.body);
    assertInterestOptions(body);
    try {
      const form = await withContext(db, dbContext(ctx), async (tx) => {
        const [created] = await tx
          .insert(forms)
          .values({ tenantId: ctx.tenantId, publicKey: generatePublicKey(), ...body })
          .returning();
        if (!created) throw new Error('Failed to create form');
        await writeAudit(tx, req.auditContext, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'form.created',
          entityType: 'form',
          entityId: created.id,
          metadata: { name: created.name },
        });
        return created;
      });
      res.status(201).json({ form, embed });
    } catch (err) {
      if (isUniqueViolation(err)) throw nameTaken();
      throw err;
    }
  });

  router.patch('/forms/:id', auth, requirePermission(['forms', 'edit']), async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    const body = updateFormBodySchema.parse(req.body);
    try {
      const form = await withContext(db, dbContext(ctx), async (tx) => {
        const [updated] = await tx
          .update(forms)
          .set(body)
          .where(and(eq(forms.tenantId, ctx.tenantId), eq(forms.id, id)))
          .returning();
        if (!updated) throw notFound();
        if (body.fields || body.interestOptions) assertInterestOptions(updated);
        await writeAudit(tx, req.auditContext, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'form.updated',
          entityType: 'form',
          entityId: id,
          metadata: { changes: body },
        });
        return updated;
      });
      res.json({ form, embed });
    } catch (err) {
      if (isUniqueViolation(err)) throw nameTaken();
      throw err;
    }
  });

  router.delete('/forms/:id', auth, requirePermission(['forms', 'edit']), async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    await withContext(db, dbContext(ctx), async (tx) => {
      const [deleted] = await tx
        .delete(forms)
        .where(and(eq(forms.tenantId, ctx.tenantId), eq(forms.id, id)))
        .returning({ name: forms.name });
      if (!deleted) throw notFound();
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'form.deleted',
        entityType: 'form',
        entityId: id,
        metadata: { name: deleted.name },
      });
    }).catch((err: unknown) => {
      if (isForeignKeyViolation(err)) throw conflict('form_in_use', 'The form has requests');
      throw err;
    });
    res.status(204).end();
  });

  return router;
}
