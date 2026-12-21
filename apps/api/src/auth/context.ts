import { and, eq } from 'drizzle-orm';

import type { Transaction } from '../db/client.js';
import { memberships, roles, userLocationScopes } from '../db/schema.js';
import type { TenantContext } from '../types.js';

/**
 * Loads the member's role and location scope for a tenant. Must run inside a
 * transaction whose RLS context is set to that tenant and user.
 */
export async function loadTenantContext(
  tx: Transaction,
  tenantId: string,
  userId: string,
): Promise<TenantContext | null> {
  const [row] = await tx
    .select({ membership: memberships, role: roles })
    .from(memberships)
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
    .limit(1);
  if (!row) return null;

  let locationIds: string[] | null = null;
  if (row.role.locationScoped) {
    const scopes = await tx
      .select({ locationId: userLocationScopes.locationId })
      .from(userLocationScopes)
      .where(
        and(
          eq(userLocationScopes.tenantId, tenantId),
          eq(userLocationScopes.membershipId, row.membership.id),
        ),
      );
    locationIds = scopes.map((s) => s.locationId);
  }

  return {
    tenantId,
    userId,
    membershipId: row.membership.id,
    role: {
      id: row.role.id,
      key: row.role.key,
      name: row.role.name,
      permissions: row.role.permissions,
      piiAccess: row.role.piiAccess,
      locationScoped: row.role.locationScoped,
    },
    locationIds,
  };
}
