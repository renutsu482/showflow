import { z } from 'zod';

/** Modules a role can be granted access to. Order is the display order. */
export const MODULES = [
  'overview',
  'leads',
  'appointments',
  'followups',
  'reports',
  'forms',
  'ad_accounts',
  'settings',
  'users',
] as const;

export type Module = (typeof MODULES)[number];

/** Access levels, from lowest to highest. `edit` implies `view`. */
export const ACCESS_LEVELS = ['none', 'view', 'edit'] as const;

export type AccessLevel = (typeof ACCESS_LEVELS)[number];

export const moduleSchema = z.enum(MODULES);
export const accessLevelSchema = z.enum(ACCESS_LEVELS);

export type Permissions = Record<Module, AccessLevel>;

/** Every module must be present, unknown keys are rejected. */
export const permissionsSchema = z.strictObject(
  Object.fromEntries(MODULES.map((m) => [m, accessLevelSchema])) as Record<
    Module,
    typeof accessLevelSchema
  >,
);

const LEVEL_RANK: Record<AccessLevel, number> = { none: 0, view: 1, edit: 2 };

export function hasAccess(
  permissions: Permissions,
  module: Module,
  required: Exclude<AccessLevel, 'none'>,
): boolean {
  return LEVEL_RANK[permissions[module]] >= LEVEL_RANK[required];
}

export function permissionsWith(
  level: AccessLevel,
  overrides: Partial<Permissions> = {},
): Permissions {
  const base = Object.fromEntries(MODULES.map((m) => [m, level])) as Permissions;
  return { ...base, ...overrides };
}

export const SYSTEM_ROLE_KEYS = ['owner', 'manager', 'store_lead', 'marketing'] as const;

export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];

export interface RoleDefinition {
  permissions: Permissions;
  /** May see personal data (name, email, phone) of leads unmasked. */
  piiAccess: boolean;
  /** Restricted to the locations assigned to the membership. */
  locationScoped: boolean;
}

/**
 * Roles created for every new tenant. Display names are UI copy and are
 * translated in the web app by key.
 */
export const SYSTEM_ROLES: Record<SystemRoleKey, RoleDefinition> = {
  owner: {
    permissions: permissionsWith('edit'),
    piiAccess: true,
    locationScoped: false,
  },
  manager: {
    permissions: permissionsWith('edit', { settings: 'none', users: 'none' }),
    piiAccess: true,
    locationScoped: false,
  },
  store_lead: {
    permissions: permissionsWith('none', {
      leads: 'edit',
      appointments: 'edit',
      followups: 'edit',
    }),
    piiAccess: true,
    locationScoped: true,
  },
  marketing: {
    permissions: permissionsWith('none', {
      overview: 'view',
      reports: 'edit',
      forms: 'edit',
      ad_accounts: 'edit',
    }),
    piiAccess: false,
    locationScoped: false,
  },
};
