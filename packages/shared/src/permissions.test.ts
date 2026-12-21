import { describe, expect, it } from 'vitest';

import { hasAccess, MODULES, permissionsSchema, permissionsWith, SYSTEM_ROLES } from './index.js';

describe('hasAccess', () => {
  const perms = permissionsWith('none', { leads: 'edit', reports: 'view' });

  it('treats edit as including view', () => {
    expect(hasAccess(perms, 'leads', 'view')).toBe(true);
    expect(hasAccess(perms, 'leads', 'edit')).toBe(true);
  });

  it('does not let view satisfy edit', () => {
    expect(hasAccess(perms, 'reports', 'view')).toBe(true);
    expect(hasAccess(perms, 'reports', 'edit')).toBe(false);
  });

  it('denies modules set to none', () => {
    expect(hasAccess(perms, 'settings', 'view')).toBe(false);
  });
});

describe('permissionsSchema', () => {
  it('requires every module', () => {
    const { users: _users, ...incomplete } = permissionsWith('view');
    expect(permissionsSchema.safeParse(incomplete).success).toBe(false);
  });

  it('rejects unknown modules', () => {
    expect(
      permissionsSchema.safeParse({ ...permissionsWith('view'), billing: 'edit' }).success,
    ).toBe(false);
  });
});

describe('SYSTEM_ROLES', () => {
  it('defines a valid permission set for every role', () => {
    for (const role of Object.values(SYSTEM_ROLES)) {
      expect(permissionsSchema.safeParse(role.permissions).success).toBe(true);
    }
  });

  it('gives owner edit on every module', () => {
    for (const m of MODULES) {
      expect(SYSTEM_ROLES.owner.permissions[m]).toBe('edit');
    }
  });

  it('keeps manager out of settings and users', () => {
    expect(SYSTEM_ROLES.manager.permissions.settings).toBe('none');
    expect(SYSTEM_ROLES.manager.permissions.users).toBe('none');
    expect(SYSTEM_ROLES.manager.permissions.leads).toBe('edit');
  });

  it('scopes store_lead to its locations and lead work only', () => {
    const r = SYSTEM_ROLES.store_lead;
    expect(r.locationScoped).toBe(true);
    expect(MODULES.filter((m) => r.permissions[m] !== 'none').sort()).toEqual(
      ['appointments', 'followups', 'leads'].sort(),
    );
  });

  it('masks personal data for marketing', () => {
    expect(SYSTEM_ROLES.marketing.piiAccess).toBe(false);
    expect(SYSTEM_ROLES.marketing.permissions.leads).toBe('none');
  });
});
