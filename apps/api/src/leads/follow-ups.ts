import { canSeeFollowUps } from '@showflow/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';

import type { Transaction } from '../db/client.js';
import { followUps, memberships, roles, userLocationScopes, users } from '../db/schema.js';

const berlinDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });

/** YYYY-MM-DD in Europe/Berlin; all DACH branches share the day. */
export const today = (now = new Date()): string => berlinDay.format(now);

/** Members who may be responsible for a follow-up of a request in this branch. */
export async function assigneesFor(
  tx: Transaction,
  tenantId: string,
  locationId: string | null,
): Promise<Array<{ id: string; name: string }>> {
  const members = await tx
    .select({
      membershipId: memberships.id,
      id: users.id,
      name: users.name,
      permissions: roles.permissions,
      locationScoped: roles.locationScoped,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(eq(memberships.tenantId, tenantId))
    .orderBy(asc(users.name));
  const inBranch = locationId
    ? await tx
        .select({ membershipId: userLocationScopes.membershipId })
        .from(userLocationScopes)
        .where(
          and(
            eq(userLocationScopes.tenantId, tenantId),
            eq(userLocationScopes.locationId, locationId),
          ),
        )
    : [];
  const allowed = new Set(inBranch.map((s) => s.membershipId));
  return members
    .filter((m) => canSeeFollowUps(m) && (!m.locationScoped || allowed.has(m.membershipId)))
    .map(({ id, name }) => ({ id, name }));
}

/** The request was sold, cancelled or erased: nothing is left to follow up. */
export async function closeFollowUps(
  tx: Transaction,
  tenantId: string,
  leadIds: string[],
): Promise<void> {
  if (leadIds.length === 0) return;
  await tx
    .update(followUps)
    .set({ status: 'cancelled', closedAt: new Date() })
    .where(
      and(
        eq(followUps.tenantId, tenantId),
        inArray(followUps.leadId, leadIds),
        eq(followUps.status, 'open'),
      ),
    );
}

/** After a move to another branch: a person who may not see it is no longer responsible. */
export async function releaseFollowUp(
  tx: Transaction,
  tenantId: string,
  leadId: string,
  locationId: string,
): Promise<void> {
  const [open] = await tx
    .select({ id: followUps.id, assigneeUserId: followUps.assigneeUserId })
    .from(followUps)
    .where(
      and(
        eq(followUps.tenantId, tenantId),
        eq(followUps.leadId, leadId),
        eq(followUps.status, 'open'),
      ),
    )
    .limit(1);
  if (!open?.assigneeUserId) return;
  const allowed = await assigneesFor(tx, tenantId, locationId);
  if (allowed.some((a) => a.id === open.assigneeUserId)) return;
  await tx.update(followUps).set({ assigneeUserId: null }).where(eq(followUps.id, open.id));
}
