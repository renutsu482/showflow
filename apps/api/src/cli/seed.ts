/**
 * Development seed with fictional businesses. All names, addresses and email
 * domains are invented; emails use the reserved .example TLD.
 * Every seeded user gets the password from SEED_USER_PASSWORD.
 * Tenants that already exist (by slug) are skipped.
 */
import {
  DEFAULT_FORM_FIELDS,
  DEFAULT_INTEREST_OPTIONS,
  PASSWORD_MIN_LENGTH,
  type SystemRoleKey,
} from '@showflow/shared';
import { eq } from 'drizzle-orm';

import type { Transaction } from '../db/client.js';
import { forms, locations, memberships, tenants, userLocationScopes, users } from '../db/schema.js';
import { requireVar } from '../env.js';
import { hashPassword } from '../lib/password.js';
import { provisionTenant } from '../tenants/provision.js';
import { openOwnerDb, runCli } from './shared.js';

interface SeedUser {
  name: string;
  email: string;
  role: SystemRoleKey;
  /** Location names, for store leads. */
  locations?: string[];
}

interface SeedTenant {
  name: string;
  slug: string;
  locations: Array<{ name: string; street: string; postalCode: string; city: string }>;
  users: SeedUser[];
  /** Location name -> lead contact email; the manager is the backup contact. */
  leadContacts: Record<string, string>;
  backupContact: string;
  /** Widget form with a fixed key, embedded by the local demo page (apps/widget/demo). */
  form: { publicKey: string; privacyPolicyUrl: string };
}

/** Origin of the widget demo page (pnpm --filter @showflow/widget demo). */
export const DEMO_SITE_ORIGIN = 'http://localhost:5174';

const WEBER = 'kuechenstudio-weber.example';
const BRANDT = 'moebelhaus-brandt.example';

export const SEED_TENANTS: SeedTenant[] = [
  {
    name: 'Küchenstudio Weber',
    slug: 'kuechenstudio-weber',
    locations: [
      { name: 'Hamburg', street: 'Lindenallee 12', postalCode: '20259', city: 'Hamburg' },
      { name: 'Berlin', street: 'Kastanienweg 48', postalCode: '10437', city: 'Berlin' },
      { name: 'München', street: 'Ahornstraße 7', postalCode: '80469', city: 'München' },
      { name: 'Köln', street: 'Birkenring 21', postalCode: '50672', city: 'Köln' },
    ],
    users: [
      { name: 'Jonas Weber', email: `jonas.weber@${WEBER}`, role: 'owner' },
      { name: 'Miriam Schulz', email: `miriam.schulz@${WEBER}`, role: 'manager' },
      {
        name: 'Lars Petersen',
        email: `lars.petersen@${WEBER}`,
        role: 'store_lead',
        locations: ['Hamburg'],
      },
      {
        name: 'Sabine Krüger',
        email: `sabine.krueger@${WEBER}`,
        role: 'store_lead',
        locations: ['Berlin'],
      },
      {
        name: 'Florian Huber',
        email: `florian.huber@${WEBER}`,
        role: 'store_lead',
        locations: ['München'],
      },
      {
        name: 'Aylin Demir',
        email: `aylin.demir@${WEBER}`,
        role: 'store_lead',
        locations: ['Köln'],
      },
      { name: 'Tobias Lang', email: `tobias.lang@${WEBER}`, role: 'marketing' },
    ],
    leadContacts: {
      Hamburg: `lars.petersen@${WEBER}`,
      Berlin: `sabine.krueger@${WEBER}`,
      München: `florian.huber@${WEBER}`,
      Köln: `aylin.demir@${WEBER}`,
    },
    backupContact: `miriam.schulz@${WEBER}`,
    form: {
      publicKey: 'demo-kuechenstudio-weber',
      privacyPolicyUrl: `https://www.${WEBER}/datenschutz`,
    },
  },
  {
    name: 'Möbelhaus Brandt',
    slug: 'moebelhaus-brandt',
    locations: [
      { name: 'Bremen', street: 'Weidenstraße 3', postalCode: '28195', city: 'Bremen' },
      { name: 'Hannover', street: 'Eschenplatz 15', postalCode: '30159', city: 'Hannover' },
    ],
    users: [
      { name: 'Katrin Brandt', email: `katrin.brandt@${BRANDT}`, role: 'owner' },
      {
        name: 'Henrik Vogel',
        email: `henrik.vogel@${BRANDT}`,
        role: 'store_lead',
        locations: ['Bremen'],
      },
    ],
    leadContacts: { Bremen: `henrik.vogel@${BRANDT}` },
    backupContact: `katrin.brandt@${BRANDT}`,
    form: {
      publicKey: 'demo-moebelhaus-brandt',
      privacyPolicyUrl: `https://www.${BRANDT}/datenschutz`,
    },
  },
];

async function seedTenant(tx: Transaction, data: SeedTenant, passwordHash: string) {
  const { tenant, roles } = await provisionTenant(tx, { name: data.name, slug: data.slug });

  const locationRows = await tx
    .insert(locations)
    .values(data.locations.map((l) => ({ tenantId: tenant.id, ...l })))
    .returning();
  const locationId = (name: string) => {
    const row = locationRows.find((l) => l.name === name);
    if (!row) throw new Error(`Unknown seed location ${name}`);
    return row.id;
  };

  const membershipByEmail = new Map<string, string>();
  for (const u of data.users) {
    const [user] = await tx
      .insert(users)
      .values({ name: u.name, email: u.email, passwordHash, locale: 'de' })
      .onConflictDoUpdate({ target: users.email, set: { name: u.name } })
      .returning();
    if (!user) throw new Error(`Failed to seed user ${u.email}`);

    const [membership] = await tx
      .insert(memberships)
      .values({ tenantId: tenant.id, userId: user.id, roleId: roles[u.role].id })
      .returning();
    if (!membership) throw new Error(`Failed to seed membership ${u.email}`);
    membershipByEmail.set(u.email, membership.id);

    if (u.locations?.length) {
      await tx.insert(userLocationScopes).values(
        u.locations.map((name) => ({
          tenantId: tenant.id,
          membershipId: membership.id,
          locationId: locationId(name),
        })),
      );
    }
  }

  for (const location of locationRows) {
    const lead = data.leadContacts[location.name];
    await tx
      .update(locations)
      .set({
        leadContactMembershipId: lead ? (membershipByEmail.get(lead) ?? null) : null,
        backupContactMembershipId: membershipByEmail.get(data.backupContact) ?? null,
      })
      .where(eq(locations.id, location.id));
  }
  await tx.insert(forms).values({
    tenantId: tenant.id,
    name: 'Website',
    publicKey: data.form.publicKey,
    allowedOrigins: [DEMO_SITE_ORIGIN],
    privacyPolicyUrl: data.form.privacyPolicyUrl,
    fields: DEFAULT_FORM_FIELDS,
    interestOptions: [...DEFAULT_INTEREST_OPTIONS],
  });
  return tenant;
}

runCli(async () => {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed a production database.');
  }
  const password = requireVar('SEED_USER_PASSWORD');
  if (password.length < PASSWORD_MIN_LENGTH) {
    throw new Error(`SEED_USER_PASSWORD must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  const passwordHash = await hashPassword(password);

  const owner = openOwnerDb();
  try {
    for (const data of SEED_TENANTS) {
      const [existing] = await owner.db
        .select({ id: tenants.id })
        .from(tenants)
        .where(eq(tenants.slug, data.slug));
      if (existing) {
        console.log(`Skipping ${data.name}: already exists.`);
        continue;
      }
      await owner.db.transaction((tx) => seedTenant(tx, data, passwordHash));
      console.log(
        `Seeded ${data.name}: ${data.locations.length} locations, ${data.users.length} users.`,
      );
    }
    console.log('Sign in with any seeded email and the SEED_USER_PASSWORD from your .env.');
  } finally {
    await owner.close();
  }
});
