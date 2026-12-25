import { canSeeFollowUps } from '@showflow/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';

import type { Transaction } from '../db/client.js';
import { followUps, leads, memberships, roles, userLocationScopes, users } from '../db/schema.js';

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

/**
 * The request is no longer sold or cancelled: the follow-up that was closed with it is open
 * again. Only the newest one can have been closed by that; one that was done stays done.
 */
export async function reopenFollowUp(
  tx: Transaction,
  tenantId: string,
  leadId: string,
): Promise<void> {
  const [latest] = await tx
    .select({ id: followUps.id, status: followUps.status })
    .from(followUps)
    .where(and(eq(followUps.tenantId, tenantId), eq(followUps.leadId, leadId)))
    .orderBy(desc(followUps.createdAt))
    .limit(1);
  if (latest?.status !== 'cancelled') return;
  await tx
    .update(followUps)
    .set({ status: 'open', closedAt: null })
    .where(eq(followUps.id, latest.id));
}

/**
 * True while the responsible person is a member who may see the request (the query must join
 * leads). Roles, branches and members change any time, so this is decided when reading;
 * otherwise a follow-up could stay with a person who never sees it. Same rule as assigneesFor.
 */
export const assigneeActive = sql<boolean>`exists (
  select 1 from ${memberships} m join ${roles} r on r.id = m.role_id
  where m.tenant_id = ${followUps.tenantId} and m.user_id = ${followUps.assigneeUserId}
    and r.permissions ->> 'followups' in ('view', 'edit')
    and r.permissions ->> 'leads' in ('view', 'edit')
    and (not r.location_scoped or exists (
      select 1 from ${userLocationScopes} s
      where s.membership_id = m.id and s.location_id = ${leads.locationId}
    ))
)`;
