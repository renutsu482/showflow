import { randomBytes } from 'node:crypto';

import {
  canManageWebhooks,
  formBodySchema,
  localeSchema,
  updateFormBodySchema,
} from '@showflow/shared';
import { and, asc, eq, getTableColumns, sql } from 'drizzle-orm';
import { Router } from 'express';

import { writeAudit } from '../audit/audit.js';
import { withContext } from '../db/client.js';
import { formRecipients, forms, tenants } from '../db/schema.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { isForeignKeyViolation, isUniqueViolation, parseId } from '../lib/http.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import type { AppDeps } from '../types.js';
import { formSurroundings } from '../widget/forms.js';
import { assertComplete, lockForm } from './form-code.js';

/** Everything but the code, which has its own route and rights. */
const { customCode: _code, ...settingColumns } = getTableColumns(forms);
const formColumns = {
  ...settingColumns,
  custom: sql<boolean>`${forms.customCode} is not null`,
};

const nameTaken = () => conflict('name_taken', 'A form with this name already exists');

const MAX_NAME = 100;

/** "Website (Kopie)", then "Website (Kopie 2)" and so on; a long name is cut. */
function copyName(name: string, taken: Set<string>): string {
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? ' (Kopie)' : ` (Kopie ${n})`;
    const candidate = name.slice(0, MAX_NAME - suffix.length) + suffix;
    if (!taken.has(candidate)) return candidate;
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
      tx
        .select(formColumns)
        .from(forms)
        .where(eq(forms.tenantId, ctx.tenantId))
        .orderBy(asc(forms.name)),
    );
    res.json({ forms: rows, embed });
  });

  /** Branches, consent texts and dates for the preview in the form editor. */
  router.get(
    '/forms/preview-data',
    auth,
    requirePermission(['forms', 'view']),
    async (req, res) => {
      const ctx = tenantContext(req);
      const locale = localeSchema.catch('de').parse(req.query.lang);
      const data = await withContext(db, dbContext(ctx), async (tx) => {
        const [tenant] = await tx
          .select({ id: tenants.id, name: tenants.name })
          .from(tenants)
          .where(eq(tenants.id, ctx.tenantId))
          .limit(1);
        if (!tenant) throw notFound();
        return formSurroundings(tx, tenant, locale, true);
      });
      res.json(data);
    },
  );

  router.post('/forms/:id/copy', auth, requirePermission(['forms', 'edit']), async (req, res) => {
    const ctx = tenantContext(req);
    const id = parseId(req.params.id);
    try {
      const form = await withContext(db, dbContext(ctx), async (tx) => {
        const all = await tx
          .select({ name: forms.name })
          .from(forms)
          .where(eq(forms.tenantId, ctx.tenantId));
        const [source] = await tx
          .select()
          .from(forms)
          .where(and(eq(forms.tenantId, ctx.tenantId), eq(forms.id, id)))
          .limit(1);
        if (!source) throw notFound();
        const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...settings } = source;
        const [created] = await tx
          .insert(forms)
          .values({
            ...settings,
            name: copyName(source.name, new Set(all.map((f) => f.name))),
            publicKey: generatePublicKey(),
            // Nothing is shown to visitors before someone has looked at it.
            active: false,
          })
          .returning(formColumns);
        if (!created) throw new Error('Failed to copy form');
        const recipients = await tx
          .select({
            tenantId: formRecipients.tenantId,
            membershipId: formRecipients.membershipId,
          })
          .from(formRecipients)
          .where(and(eq(formRecipients.tenantId, ctx.tenantId), eq(formRecipients.formId, id)));
        if (recipients.length > 0) {
          await tx
            .insert(formRecipients)
            .values(recipients.map((r) => ({ ...r, formId: created.id })));
        }
        await writeAudit(tx, req.auditContext, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'form.created',
          entityType: 'form',
          entityId: created.id,
          metadata: { name: created.name, copiedFrom: source.name },
        });
        return created;
      });
      res.status(201).json({ form, embed });
    } catch (err) {
      if (isUniqueViolation(err)) throw nameTaken();
      throw err;
    }
  });

  router.post('/forms', auth, requirePermission(['forms', 'edit']), async (req, res) => {
    const ctx = tenantContext(req);
    const { custom, ...body } = formBodySchema.parse(req.body);
    if (custom && !canManageWebhooks(ctx.role)) throw forbidden();
    try {
      const form = await withContext(db, dbContext(ctx), async (tx) => {
        const [created] = await tx
          .insert(forms)
          .values({
            tenantId: ctx.tenantId,
            publicKey: generatePublicKey(),
            ...body,
            ...(custom && { customCode: '', active: false }),
          })
          .returning(formColumns);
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
        if (body.active) {
          const { code } = await lockForm(tx, ctx.tenantId, id);
          if (code !== null) assertComplete(code);
        }
        const [updated] = await tx
          .update(forms)
          .set(body)
          .where(and(eq(forms.tenantId, ctx.tenantId), eq(forms.id, id)))
          .returning(formColumns);
        if (!updated) throw notFound();
        await writeAudit(tx, req.auditContext, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'form.updated',
          entityType: 'form',
          entityId: id,
          // Which settings changed; the whole form would drown the entry.
          metadata: { name: updated.name, fields: Object.keys(body) },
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
