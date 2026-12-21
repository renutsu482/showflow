import { SYSTEM_ROLE_KEYS, SYSTEM_ROLES, type SystemRoleKey } from '@showflow/shared';
import { sql } from 'drizzle-orm';

import type { Transaction } from '../db/client.js';
import { roles, tenants } from '../db/schema.js';

/** Default display names; the web app translates system roles by key. */
export const SYSTEM_ROLE_NAMES: Record<SystemRoleKey, string> = {
  owner: 'Inhaber',
  manager: 'Manager',
  store_lead: 'Filialleitung',
  marketing: 'Marketing',
};

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Creates a tenant with its system roles. Runs as the migration role, which
 * owns the tables; the RLS context is set anyway so the same code works if
 * RLS is ever forced for the owner.
 */
export async function provisionTenant(tx: Transaction, params: { name: string; slug: string }) {
  if (!SLUG_PATTERN.test(params.slug)) {
    throw new Error(`Invalid slug "${params.slug}": use lowercase letters, digits and dashes`);
  }
  const id = crypto.randomUUID();
  await tx.execute(sql`select set_config('app.tenant_id', ${id}, true)`);

  const [tenant] = await tx
    .insert(tenants)
    .values({ id, name: params.name, slug: params.slug })
    .returning();
  if (!tenant) throw new Error('Failed to create tenant');

  const created = await tx
    .insert(roles)
    .values(
      SYSTEM_ROLE_KEYS.map((key) => ({
        tenantId: id,
        key,
        name: SYSTEM_ROLE_NAMES[key],
        isSystem: true,
        ...SYSTEM_ROLES[key],
      })),
    )
    .returning();

  const roleByKey = Object.fromEntries(created.map((r) => [r.key, r])) as Record<
    SystemRoleKey,
    (typeof created)[number]
  >;
  return { tenant, roles: roleByKey };
}
