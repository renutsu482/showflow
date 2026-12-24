import { formRecipientsBodySchema } from '@showflow/shared';
import { and, asc, eq } from 'drizzle-orm';
import { Router } from 'express';

import { writeAudit } from '../audit/audit.js';
import { withContext, type Transaction } from '../db/client.js';
import { formRecipients, forms, locations, memberships, roles, users } from '../db/schema.js';
import { canUseLocation } from '../leads/service.js';
import { badRequest, notFound } from '../lib/errors.js';
import { parseId } from '../lib/http.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import { escalationRecipients, mayGetCopies, recipientOf } from '../notify/recipients.js';
import type { AppDeps, TenantContext } from '../types.js';

async function findForm(tx: Transaction, ctx: TenantContext, id: string, lock = false) {
  const query = tx
    .select({ id: forms.id, name: forms.name })
    .from(forms)
    .where(and(eq(forms.tenantId, ctx.tenantId), eq(forms.id, id)));
  const [form] = lock ? await query.for('update') : await query;
  if (!form) throw notFound();
  return form;
}

/** Members whose role may see requests with contact details. */
async function eligibleMembers(tx: Transaction, ctx: TenantContext) {
  const rows = await tx
    .select({ membershipId: memberships.id, name: users.name, role: roles })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(eq(memberships.tenantId, ctx.tenantId))
    .orderBy(asc(users.name));
  return rows
    .filter((row) => mayGetCopies(row.role))
    .map(({ membershipId, name, role }) => ({
      membershipId,
      name,
      allBranches: !role.locationScoped,
    }));
}

async function chosenMembers(tx: Transaction, ctx: TenantContext, formId: string) {
  const rows = await tx
    .select({ id: formRecipients.membershipId })
    .from(formRecipients)
    .where(and(eq(formRecipients.tenantId, ctx.tenantId), eq(formRecipients.formId, formId)));
  return rows.map((row) => row.id);
}

/** Who is told about a request of the form. Names only: forms: view does not include contacts. */
async function overview(tx: Transaction, ctx: TenantContext, formId: string) {
  const all = await tx
    .select()
    .from(locations)
    .where(eq(locations.tenantId, ctx.tenantId))
    .orderBy(asc(locations.name));
  const branches = [];
  for (const location of all.filter((l) => canUseLocation(ctx, l.id))) {
    const contact = await recipientOf(tx, location.leadContactMembershipId);
    const next = await escalationRecipients(tx, ctx.tenantId, location.backupContactMembershipId);
    // The same rule as in dispatchLead: without a contact everyone else is told at once.
    const first = contact ? [contact] : next;
    branches.push({
      id: location.id,
      name: location.name,
      first: first.map((r) => r.name),
      sms: first.some((r) => r.phone !== null),
      escalationMinutes: location.escalationMinutes,
      then: contact ? next.map((r) => r.name) : [],
    });
  }
  const eligible = await eligibleMembers(tx, ctx);
  const chosen = await chosenMembers(tx, ctx, formId);
  return {
    branches,
    // Someone who lost access gets nothing, so they are not shown as a recipient.
    recipients: eligible.map((m) => m.membershipId).filter((id) => chosen.includes(id)),
    eligible,
  };
}

/** Extra recipients of a form, and an overview of who is notified per branch. */
export function formNotificationsRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();
  const auth = requireAuth(deps);

  router.get(
    '/forms/:id/notifications',
    auth,
    requirePermission(['forms', 'view']),
    async (req, res) => {
      const ctx = tenantContext(req);
      const id = parseId(req.params.id);
      const result = await withContext(db, dbContext(ctx), async (tx) => {
        await findForm(tx, ctx, id);
        return overview(tx, ctx, id);
      });
      res.json(result);
    },
  );

  router.put(
    '/forms/:id/recipients',
    auth,
    requirePermission(['forms', 'edit']),
    async (req, res) => {
      const ctx = tenantContext(req);
      const id = parseId(req.params.id);
      const { membershipIds } = formRecipientsBodySchema.parse(req.body);
      const result = await withContext(db, dbContext(ctx), async (tx) => {
        // Locked, so that two saves do not mix their lists.
        const form = await findForm(tx, ctx, id, true);
        const eligible = new Set((await eligibleMembers(tx, ctx)).map((m) => m.membershipId));
        if (!membershipIds.every((m) => eligible.has(m))) {
          throw badRequest('invalid_recipient', 'A member may not see requests');
        }
        const before = await chosenMembers(tx, ctx, id);
        const same =
          before.length === membershipIds.length && before.every((m) => membershipIds.includes(m));
        if (!same) {
          await tx
            .delete(formRecipients)
            .where(and(eq(formRecipients.tenantId, ctx.tenantId), eq(formRecipients.formId, id)));
          if (membershipIds.length > 0) {
            await tx.insert(formRecipients).values(
              membershipIds.map((membershipId) => ({
                tenantId: ctx.tenantId,
                formId: id,
                membershipId,
              })),
            );
          }
          await writeAudit(tx, req.auditContext, {
            tenantId: ctx.tenantId,
            actorUserId: ctx.userId,
            action: 'form.recipients_updated',
            entityType: 'form',
            entityId: id,
            metadata: {
              name: form.name,
              before: { recipientMembershipIds: before },
              after: { recipientMembershipIds: membershipIds },
            },
          });
        }
        return overview(tx, ctx, id);
      });
      res.json(result);
    },
  );

  return router;
}
