import { asc, eq } from 'drizzle-orm';

import { withContext, type Database } from '../db/client.js';
import { memberships, tenants, users } from '../db/schema.js';
import { unauthorized } from '../lib/errors.js';
import { loadTenantContext } from './context.js';

/** Response of GET /auth/me, also returned by login, switch-tenant and accept-invitation. */
export async function buildMe(db: Database, userId: string, activeTenantId: string | null) {
  return withContext(db, { tenantId: activeTenantId, userId }, async (tx) => {
    const [user] = await tx
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        phone: users.phone,
        locale: users.locale,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) throw unauthorized();

    const memberTenants = await tx
      .select({ id: tenants.id, name: tenants.name, slug: tenants.slug })
      .from(memberships)
      .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
      .where(eq(memberships.userId, userId))
      .orderBy(asc(tenants.name));

    const ctx = activeTenantId ? await loadTenantContext(tx, activeTenantId, userId) : null;

    return {
      user,
      tenant: ctx ? (memberTenants.find((t) => t.id === ctx.tenantId) ?? null) : null,
      tenants: memberTenants,
      role: ctx
        ? {
            id: ctx.role.id,
            key: ctx.role.key,
            name: ctx.role.name,
            permissions: ctx.role.permissions,
            piiAccess: ctx.role.piiAccess,
            locationScoped: ctx.role.locationScoped,
          }
        : null,
      locationIds: ctx?.locationIds ?? null,
    };
  });
}

/** The user's tenant ids, oldest membership first. */
export async function listMembershipTenantIds(db: Database, userId: string): Promise<string[]> {
  const rows = await withContext(db, { userId }, (tx) =>
    tx
      .select({ tenantId: memberships.tenantId })
      .from(memberships)
      .where(eq(memberships.userId, userId))
      .orderBy(asc(memberships.createdAt)),
  );
  return rows.map((r) => r.tenantId);
}
