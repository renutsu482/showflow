/**
 * Row level security, checked directly against Postgres as the runtime role.
 * These tests do not go through the API: they prove isolation holds even if
 * an API query forgot its tenant filter.
 */
import { DEFAULT_FORM_FIELDS, EMPTY_FORM_TEXTS } from '@showflow/shared';
import { eq, sql } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { withContext } from '../src/db/client.js';
import {
  auditLogs,
  forms,
  invitations,
  locations,
  memberships,
  roles,
  tenants,
  userLocationScopes,
  webhookDeliveries,
  webhooks,
} from '../src/db/schema.js';
import { pgErrorCode } from '../src/lib/http.js';
import { hashToken } from '../src/lib/tokens.js';
import {
  createLocation,
  createMember,
  createTenant,
  describeDb,
  useTestContext,
} from './helpers.js';

/** SQLSTATE of the Postgres error a promise rejects with (drizzle wraps it). */
async function sqlState(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (err) {
    return pgErrorCode(err);
  }
  throw new Error('expected the query to fail');
}

const INSUFFICIENT_PRIVILEGE = '42501'; // also raised for RLS WITH CHECK violations
const FOREIGN_KEY_VIOLATION = '23503';

describeDb('row level security', () => {
  const ctx = useTestContext();

  async function twoTenants() {
    const a = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    const b = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
    const locA = await createLocation(ctx, a.tenant.id, 'Hamburg');
    const locB = await createLocation(ctx, b.tenant.id, 'Bremen');
    const userA = await createMember(ctx, a, 'a@weber.example', 'store_lead', [locA.id]);
    const userB = await createMember(ctx, b, 'b@brandt.example', 'store_lead', [locB.id]);
    await ctx.owner.db.insert(invitations).values([
      {
        tenantId: a.tenant.id,
        email: 'x@weber.example',
        roleId: a.roles.manager.id,
        tokenHash: hashToken('token-a'),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
      {
        tenantId: b.tenant.id,
        email: 'y@brandt.example',
        roleId: b.roles.manager.id,
        tokenHash: hashToken('token-b'),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    ]);
    await ctx.owner.db.insert(auditLogs).values([
      { tenantId: a.tenant.id, action: 'test.a' },
      { tenantId: b.tenant.id, action: 'test.b' },
      { tenantId: null, action: 'test.none' },
    ]);
    return { a, b, locA, locB, userA, userB };
  }

  it('runs the API as a role that cannot bypass RLS', async () => {
    const result = await ctx.appDb.db.execute(
      sql`select rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
    );
    expect(result.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it('shows only the current tenant in every tenant-scoped table', async () => {
    const { a, b } = await twoTenants();

    const seen = await withContext(ctx.appDb.db, { tenantId: a.tenant.id }, async (tx) => ({
      roles: await tx.select({ t: roles.tenantId }).from(roles),
      memberships: await tx.select({ t: memberships.tenantId }).from(memberships),
      locations: await tx.select({ t: locations.tenantId }).from(locations),
      scopes: await tx.select({ t: userLocationScopes.tenantId }).from(userLocationScopes),
      invitations: await tx.select({ t: invitations.tenantId }).from(invitations),
      audit: await tx.select({ t: auditLogs.tenantId }).from(auditLogs),
      tenants: await tx.select({ id: tenants.id }).from(tenants),
    }));

    for (const [table, rows] of Object.entries(seen)) {
      expect(rows.length, table).toBeGreaterThan(0);
      for (const row of rows) {
        expect('t' in row ? row.t : row.id, table).toBe(a.tenant.id);
      }
    }
    expect(seen.tenants.map((t) => t.id)).not.toContain(b.tenant.id);
  });

  it('shows no tenant data without a context', async () => {
    await twoTenants();
    const seen = await withContext(ctx.appDb.db, {}, async (tx) => [
      ...(await tx.select({ id: roles.id }).from(roles)),
      ...(await tx.select({ id: memberships.id }).from(memberships)),
      ...(await tx.select({ id: locations.id }).from(locations)),
      ...(await tx.select({ id: invitations.id }).from(invitations)),
      ...(await tx.select({ id: tenants.id }).from(tenants)),
    ]);
    expect(seen).toEqual([]);
    // Also outside a transaction, where no setting exists at all.
    expect(await ctx.appDb.db.select().from(locations)).toEqual([]);
  });

  it('lets a user see their own memberships and tenants across tenants, nothing else', async () => {
    const { a, b, userA } = await twoTenants();
    await ctx.owner.db
      .insert(memberships)
      .values({ tenantId: b.tenant.id, userId: userA.user.id, roleId: b.roles.marketing.id });

    const seen = await withContext(ctx.appDb.db, { userId: userA.user.id }, async (tx) => ({
      memberships: await tx.select().from(memberships),
      tenants: await tx.select().from(tenants),
      locations: await tx.select().from(locations),
    }));
    expect(seen.memberships.map((m) => m.userId)).toEqual([userA.user.id, userA.user.id]);
    expect(seen.tenants.map((t) => t.id).sort()).toEqual([a.tenant.id, b.tenant.id].sort());
    expect(seen.locations).toEqual([]);
  });

  it('rejects writes into another tenant', async () => {
    const { a, b } = await twoTenants();
    expect(
      await sqlState(
        withContext(ctx.appDb.db, { tenantId: a.tenant.id }, (tx) =>
          tx.insert(locations).values({ tenantId: b.tenant.id, name: 'Sneaky' }),
        ),
      ),
    ).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('cannot update or delete rows of another tenant', async () => {
    const { a, locB } = await twoTenants();
    const result = await withContext(ctx.appDb.db, { tenantId: a.tenant.id }, async (tx) => ({
      updated: await tx
        .update(locations)
        .set({ name: 'Hacked' })
        .where(eq(locations.id, locB.id))
        .returning(),
      deleted: await tx.delete(locations).where(eq(locations.id, locB.id)).returning(),
    }));
    expect(result).toEqual({ updated: [], deleted: [] });
    const [still] = await ctx.owner.db.select().from(locations).where(eq(locations.id, locB.id));
    expect(still?.name).toBe('Bremen');
  });

  it('keeps the audit log append-only for the runtime role', async () => {
    const { a } = await twoTenants();
    expect(
      await sqlState(
        withContext(ctx.appDb.db, { tenantId: a.tenant.id }, (tx) => tx.delete(auditLogs)),
      ),
    ).toBe(INSUFFICIENT_PRIVILEGE);
    expect(
      await sqlState(
        withContext(ctx.appDb.db, { tenantId: a.tenant.id }, (tx) =>
          tx.update(auditLogs).set({ action: 'tampered' }),
        ),
      ),
    ).toBe(INSUFFICIENT_PRIVILEGE);
    const [count] = await ctx.owner.db
      .execute(sql`select count(*)::int as n from audit_logs`)
      .then((r) => r.rows);
    expect(count).toEqual({ n: 3 });
  });

  it('allows tenant-less audit entries but not entries for another tenant', async () => {
    const { a, b } = await twoTenants();
    await withContext(ctx.appDb.db, {}, (tx) =>
      tx.insert(auditLogs).values({ tenantId: null, action: 'auth.login_failed' }),
    );
    expect(
      await sqlState(
        withContext(ctx.appDb.db, { tenantId: a.tenant.id }, (tx) =>
          tx.insert(auditLogs).values({ tenantId: b.tenant.id, action: 'forged' }),
        ),
      ),
    ).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('does not let the runtime role create tenants', async () => {
    expect(
      await sqlState(ctx.appDb.db.insert(tenants).values({ name: 'Rogue', slug: 'rogue' })),
    ).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('blocks cross-tenant references with foreign keys, even for the table owner', async () => {
    const { a, b, userA } = await twoTenants();
    expect(
      await sqlState(
        ctx.owner.db
          .update(memberships)
          .set({ roleId: b.roles.owner.id })
          .where(eq(memberships.id, userA.membership.id)),
      ),
    ).toBe(FOREIGN_KEY_VIOLATION);
    const locB = await createLocation(ctx, b.tenant.id, 'Hannover');
    expect(
      await sqlState(
        ctx.owner.db.insert(userLocationScopes).values({
          tenantId: a.tenant.id,
          membershipId: userA.membership.id,
          locationId: locB.id,
        }),
      ),
    ).toBe(FOREIGN_KEY_VIOLATION);
  });

  it('isolates webhooks and their deliveries', async () => {
    const { a, b } = await twoTenants();
    const hooks = [];
    for (const { tenant } of [a, b]) {
      const [form] = await ctx.owner.db
        .insert(forms)
        .values({
          tenantId: tenant.id,
          publicKey: tenant.slug,
          name: 'Website',
          privacyPolicyUrl: 'https://www.example.com/datenschutz',
          fields: DEFAULT_FORM_FIELDS,
          texts: EMPTY_FORM_TEXTS,
        })
        .returning();
      const [hook] = await ctx.owner.db
        .insert(webhooks)
        .values({
          tenantId: tenant.id,
          formId: form!.id,
          name: 'CRM',
          url: 'https://hooks.example.com/',
        })
        .returning();
      await ctx.owner.db
        .insert(webhookDeliveries)
        .values({ tenantId: tenant.id, webhookId: hook!.id });
      hooks.push(hook!);
    }
    const [hookA, hookB] = hooks;

    const seen = await withContext(ctx.appDb.db, { tenantId: a.tenant.id }, async (tx) => ({
      webhooks: await tx.select({ t: webhooks.tenantId }).from(webhooks),
      deliveries: await tx.select({ t: webhookDeliveries.tenantId }).from(webhookDeliveries),
    }));
    expect(seen).toEqual({ webhooks: [{ t: a.tenant.id }], deliveries: [{ t: a.tenant.id }] });

    // Neither another tenant's form nor its webhook can be referenced, even by the owner.
    expect(
      await sqlState(
        ctx.owner.db
          .update(webhooks)
          .set({ formId: hookB!.formId })
          .where(eq(webhooks.id, hookA!.id)),
      ),
    ).toBe(FOREIGN_KEY_VIOLATION);
    expect(
      await sqlState(
        ctx.owner.db
          .insert(webhookDeliveries)
          .values({ tenantId: a.tenant.id, webhookId: hookB!.id }),
      ),
    ).toBe(FOREIGN_KEY_VIOLATION);
    expect(
      await sqlState(
        withContext(ctx.appDb.db, { tenantId: a.tenant.id }, (tx) => tx.delete(webhookDeliveries)),
      ),
    ).toBe(INSUFFICIENT_PRIVILEGE);
    // Deleting the webhook takes its deliveries along.
    await withContext(ctx.appDb.db, { tenantId: a.tenant.id }, (tx) =>
      tx.delete(webhooks).where(eq(webhooks.id, hookA!.id)),
    );
    expect((await ctx.owner.db.select().from(webhookDeliveries)).map((d) => d.webhookId)).toEqual([
      hookB!.id,
    ]);
  });

  it('finds invitations by token hash only through the security definer function', async () => {
    const { b } = await twoTenants();
    const result = await ctx.appDb.db.execute(
      sql`select tenant_id, email from find_invitation_by_token_hash(${hashToken('token-b')})`,
    );
    expect(result.rows).toEqual([{ tenant_id: b.tenant.id, email: 'y@brandt.example' }]);
    const none = await ctx.appDb.db.execute(
      sql`select * from find_invitation_by_token_hash(${hashToken('unknown')})`,
    );
    expect(none.rows).toEqual([]);
  });
});
