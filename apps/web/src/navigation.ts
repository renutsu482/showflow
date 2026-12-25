import {
  IconBellRinging,
  IconBuildingStore,
  IconCalendarEvent,
  IconChartBar,
  IconForms,
  IconHistory,
  IconInbox,
  IconLayoutDashboard,
  IconReceiptEuro,
  IconShieldLock,
  IconSpeakerphone,
  IconUsers,
  type Icon,
} from '@tabler/icons-react';

import type { Me } from './api/types';
import { can, type AccessRule } from './auth/access';
import { canImportSales, canSeeFollowUps } from '@showflow/shared';

export interface NavItem {
  id: string;
  path: string;
  /** i18n key of the label. */
  label: string;
  icon: Icon;
  section: 'workspace' | 'setup';
  /** Any one rule grants access; the same rules guard the route. */
  access: AccessRule[];
  /** Further condition on the role, for the entry and the route. */
  allow?: (role: NonNullable<Me['role']>) => boolean;
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: 'overview',
    path: '/overview',
    label: 'nav.overview',
    icon: IconLayoutDashboard,
    section: 'workspace',
    access: [['overview', 'view']],
  },
  {
    id: 'leads',
    path: '/leads',
    label: 'nav.leads',
    icon: IconInbox,
    section: 'workspace',
    access: [['leads', 'view']],
  },
  {
    id: 'appointments',
    path: '/appointments',
    label: 'nav.appointments',
    icon: IconCalendarEvent,
    section: 'workspace',
    access: [['appointments', 'view']],
  },
  {
    id: 'sales',
    path: '/sales',
    label: 'nav.sales',
    icon: IconReceiptEuro,
    section: 'workspace',
    access: [['leads', 'edit']],
    allow: canImportSales,
  },
  {
    id: 'followups',
    path: '/followups',
    label: 'nav.followups',
    icon: IconBellRinging,
    section: 'workspace',
    access: [['followups', 'view']],
    allow: canSeeFollowUps,
  },
  {
    id: 'reports',
    path: '/reports',
    label: 'nav.reports',
    icon: IconChartBar,
    section: 'workspace',
    access: [['reports', 'view']],
  },
  {
    id: 'locations',
    path: '/settings/locations',
    label: 'nav.locations',
    icon: IconBuildingStore,
    section: 'setup',
    access: [['settings', 'view']],
  },
  {
    id: 'users',
    path: '/settings/users',
    label: 'nav.users',
    icon: IconUsers,
    section: 'setup',
    access: [['users', 'view']],
  },
  {
    id: 'roles',
    path: '/settings/roles',
    label: 'nav.roles',
    icon: IconShieldLock,
    section: 'setup',
    access: [
      ['settings', 'view'],
      ['users', 'view'],
    ],
  },
  {
    id: 'forms',
    path: '/settings/forms',
    label: 'nav.forms',
    icon: IconForms,
    section: 'setup',
    access: [['forms', 'view']],
  },
  {
    id: 'adAccounts',
    path: '/settings/ad-accounts',
    label: 'nav.adAccounts',
    icon: IconSpeakerphone,
    section: 'setup',
    access: [['ad_accounts', 'view']],
  },
  {
    id: 'auditLog',
    path: '/settings/audit-log',
    label: 'nav.auditLog',
    icon: IconHistory,
    section: 'setup',
    access: [['settings', 'view']],
  },
];

export const navItem = (id: string): NavItem => {
  const item = NAV_ITEMS.find((i) => i.id === id);
  if (!item) throw new Error(`Unknown navigation item ${id}`);
  return item;
};

export const mayOpen = (me: Me | null | undefined, item: NavItem) =>
  can(me, ...item.access) && (!item.allow || Boolean(me?.role && item.allow(me.role)));

/** Navigation entries the user's role may open, in display order. */
export const visibleNavItems = (me: Me | null | undefined) =>
  NAV_ITEMS.filter((item) => mayOpen(me, item));
