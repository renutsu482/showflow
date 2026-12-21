import { randomBytes } from 'node:crypto';

import { formBodySchema, updateFormBodySchema } from '@showflow/shared';
import { and, asc, eq } from 'drizzle-orm';
import { Router } from 'express';

import { writeAudit } from '../audit/audit.js';
import { withContext } from '../db/client.js';
import { forms } from '../db/schema.js';
import { conflict, notFound } from '../lib/errors.js';
import { isUniqueViolation, parseId } from '../lib/http.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import type { AppDeps } from '../types.js';

const nameTaken = () => conflict('name_taken', 'A form with this name already exists');

/** Public, unguessable form identifier for the embed code (not a secret). */
export const generatePublicKey = () => randomBytes(12).toString('base64url');

/**
 * Widget forms of the tenant. Forms are deactivated rather than deleted, so
 * leads keep the form they came from.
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

  return router;
}
