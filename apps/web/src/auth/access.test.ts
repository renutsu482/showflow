import { SYSTEM_ROLES } from '@showflow/shared';
import { describe, expect, it } from 'vitest';

import type { Me } from '../api/types';
import { can, safeNextPath } from './access';

const meWith = (key: keyof typeof SYSTEM_ROLES): Me => ({
  user: { id: 'u', email: 'a@example.com', name: 'A', phone: null, locale: 'de' },
  tenant: { id: 't', name: 'T', slug: 't' },
  tenants: [],
  role: { id: 'r', key, name: key, ...SYSTEM_ROLES[key] },
  locationIds: null,
});

describe('can', () => {
  it('follows the system role matrix', () => {
    expect(can(meWith('owner'), ['settings', 'edit'])).toBe(true);
    expect(can(meWith('manager'), ['settings', 'view'])).toBe(false);
    expect(can(meWith('manager'), ['leads', 'edit'])).toBe(true);
    expect(can(meWith('store_lead'), ['reports', 'view'])).toBe(false);
    expect(can(meWith('marketing'), ['overview', 'view'])).toBe(true);
    expect(can(meWith('marketing'), ['overview', 'edit'])).toBe(false);
  });

  it('passes if any rule matches and fails without a role', () => {
    expect(can(meWith('marketing'), ['users', 'view'], ['forms', 'view'])).toBe(true);
    expect(can(null, ['overview', 'view'])).toBe(false);
  });
});

describe('safeNextPath', () => {
  it('only allows same-site paths', () => {
    expect(safeNextPath('/settings/users?x=1')).toBe('/settings/users?x=1');
    expect(safeNextPath('https://evil.example')).toBe('/');
    expect(safeNextPath('//evil.example')).toBe('/');
    expect(safeNextPath('/\\evil.example')).toBe('/');
    expect(safeNextPath(null)).toBe('/');
  });
});
