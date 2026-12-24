import { hasAccess, type Locale } from '@showflow/shared';
import { and, asc, eq, inArray, notInArray } from 'drizzle-orm';

import { loadTenantContext } from '../auth/context.js';
import type { Transaction } from '../db/client.js';
import { formRecipients, memberships, notifications, roles, users } from '../db/schema.js';
import { canUseLocation } from '../leads/service.js';
import type { TenantContext } from '../types.js';

export interface Recipient {
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  locale: Locale;
}

const person = {
  userId: users.id,
  name: users.name,
  email: users.email,
  phone: users.phone,
  locale: users.locale,
};

export async function recipientOf(
  tx: Transaction,
  membershipId: string | null,
): Promise<Recipient | null> {
  if (!membershipId) return null;
  const [row] = await tx
    .select(person)
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.id, membershipId))
    .limit(1);
  return row ?? null;
}

export async function owners(tx: Transaction, tenantId: string): Promise<Recipient[]> {
  return tx
    .select(person)
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.tenantId, tenantId), eq(roles.key, 'owner')))
    .orderBy(asc(users.name));
}

/** Backup contact first, then the owners; each person once. */
export async function escalationRecipients(
  tx: Transaction,
  tenantId: string,
  backupMembershipId: string | null,
): Promise<Recipient[]> {
  const list = [await recipientOf(tx, backupMembershipId), ...(await owners(tx, tenantId))];
  const seen = new Set<string>();
  return list.filter((r): r is Recipient => {
    if (!r || seen.has(r.userId)) return false;
    seen.add(r.userId);
    return true;
  });
}

/** A copy has the customer's contact details: only for roles that see them in the app. */
export const mayGetCopies = (role: Pick<TenantContext['role'], 'permissions' | 'piiAccess'>) =>
  role.piiAccess && hasAccess(role.permissions, 'leads', 'view');

/** Checked when a copy is planned and again when it is sent: access can change any time. */
export async function mayGetCopy(
  tx: Transaction,
  tenantId: string,
  userId: string | null,
  locationId: string | null,
): Promise<boolean> {
  const member = userId ? await loadTenantContext(tx, tenantId, userId) : null;
  if (!member || !mayGetCopies(member.role)) return false;
  return locationId ? canUseLocation(member, locationId) : member.locationIds === null;
}

/** Extra recipients of the form who may see the lead and were not told about it yet. */
export async function copyRecipients(
  tx: Transaction,
  lead: { id: string; tenantId: string; formId: string | null; locationId: string | null },
  told: Recipient[],
): Promise<Recipient[]> {
  if (!lead.formId) return [];
  const chosen = await tx
    .select(person)
    .from(formRecipients)
    .innerJoin(memberships, eq(memberships.id, formRecipients.membershipId))
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(formRecipients.tenantId, lead.tenantId), eq(formRecipients.formId, lead.formId)))
    .orderBy(asc(users.name));
  if (chosen.length === 0) return [];
  // A lead that moved to another branch is dispatched again.
  const before = await tx
    .select({ userId: notifications.recipientUserId })
    .from(notifications)
    .where(
      and(
        eq(notifications.leadId, lead.id),
        inArray(
          notifications.recipientUserId,
          chosen.map((r) => r.userId),
        ),
        notInArray(notifications.status, ['cancelled', 'failed']),
      ),
    );
  const skip = new Set([...told, ...before].map((r) => r.userId));
  const result: Recipient[] = [];
  for (const recipient of chosen) {
    if (skip.has(recipient.userId)) continue;
    if (await mayGetCopy(tx, lead.tenantId, recipient.userId, lead.locationId)) {
      result.push(recipient);
    }
  }
  return result;
}
