import { render } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { SYSTEM_ROLES, type SystemRoleKey } from '@showflow/shared';
import { vi } from 'vitest';

import { createQueryClient } from '../api/queryClient';
import type { Location, Me, Member, Role } from '../api/types';
import { i18n } from '../i18n';
import { routes } from '../router';

export const TENANT = { id: 't-weber', name: 'Küchenstudio Weber', slug: 'kuechenstudio-weber' };
export const LOCATION_IDS = { hamburg: 'l-hamburg', berlin: 'l-berlin' };

export function makeRole(key: SystemRoleKey): Role {
  const names = {
    owner: 'Inhaber',
    manager: 'Manager',
    store_lead: 'Filialleitung',
    marketing: 'Marketing',
  };
  return { id: `r-${key}`, key, name: names[key], isSystem: true, ...SYSTEM_ROLES[key] };
}

export function makeMe(key: SystemRoleKey, overrides: Partial<Me> = {}): Me {
  const { id, name, permissions, piiAccess, locationScoped } = makeRole(key);
  return {
    user: {
      id: 'u-jonas',
      email: 'jonas.weber@kuechenstudio-weber.example',
      name: 'Jonas Weber',
      phone: null,
      locale: 'de',
    },
    tenant: TENANT,
    tenants: [TENANT],
    role: { id, key, name, permissions, piiAccess, locationScoped },
    locationIds: locationScoped ? [LOCATION_IDS.hamburg] : null,
    ...overrides,
  };
}

export const LOCATIONS: Location[] = [
  {
    id: LOCATION_IDS.berlin,
    name: 'Berlin',
    street: 'Friedrichstraße 10',
    postalCode: '10117',
    city: 'Berlin',
    country: 'DE',
    timezone: 'Europe/Berlin',
    leadContactMembershipId: 'm-sabine',
    backupContactMembershipId: null,
    escalationMinutes: 20,
    reminderHours: [24],
    phone: '',
    photoUrl: '',
    wishDays: [1, 2, 3, 4, 5, 6],
    wishTimes: ['10:00', '12:00', '14:00', '16:00'],
    createdAt: '2026-12-01T09:00:00Z',
    updatedAt: '2026-12-01T09:00:00Z',
  },
  {
    id: LOCATION_IDS.hamburg,
    name: 'Hamburg',
    street: 'Jungfernstieg 1',
    postalCode: '20095',
    city: 'Hamburg',
    country: 'DE',
    timezone: 'Europe/Berlin',
    leadContactMembershipId: 'm-lars',
    backupContactMembershipId: 'm-miriam',
    escalationMinutes: 15,
    reminderHours: [24],
    phone: '',
    photoUrl: '',
    wishDays: [1, 2, 3, 4, 5, 6],
    wishTimes: ['10:00', '12:00', '14:00', '16:00'],
    createdAt: '2026-12-01T09:00:00Z',
    updatedAt: '2026-12-01T09:00:00Z',
  },
];

export const MEMBERS: Member[] = [
  {
    id: 'm-jonas',
    userId: 'u-jonas',
    name: 'Jonas Weber',
    email: 'jonas.weber@kuechenstudio-weber.example',
    roleId: 'r-owner',
    roleKey: 'owner',
    roleName: 'Inhaber',
    hasPhone: true,
    createdAt: '2026-11-02T09:00:00Z',
    locationIds: [],
  },
  {
    id: 'm-lars',
    userId: 'u-lars',
    name: 'Lars Petersen',
    email: 'lars.petersen@kuechenstudio-weber.example',
    roleId: 'r-store_lead',
    roleKey: 'store_lead',
    roleName: 'Filialleitung',
    hasPhone: false,
    createdAt: '2026-11-10T09:00:00Z',
    locationIds: [LOCATION_IDS.hamburg],
  },
];

export interface MockResponse {
  status: number;
  body?: unknown;
}
type Handler = MockResponse | ((body: unknown) => MockResponse | Promise<MockResponse>);

export interface ApiCall {
  method: string;
  path: string;
  body: unknown;
}

export const ok = (body: unknown): MockResponse => ({ status: 200, body });
export const fail = (status: number, code: string): MockResponse => ({
  status,
  body: { error: { code, message: code } },
});

/**
 * Replaces fetch. Handlers are keyed "METHOD /path" (without /api); unknown
 * requests answer 404 so a missing mock is visible in the test.
 */
export function mockApi(handlers: Record<string, Handler>) {
  const calls: ApiCall[] = [];
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const path = input.replace(/^\/api/, '');
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    calls.push({ method, path, body });
    const handler = handlers[`${method} ${path}`] ?? handlers[`${method} ${path.split('?')[0]}`];
    const result = handler
      ? typeof handler === 'function'
        ? await handler(body)
        : handler
      : fail(404, 'not_found');
    return new Response(result.status === 204 ? null : JSON.stringify(result.body ?? null), {
      status: result.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

export function renderApp(path: string) {
  const client = createQueryClient();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nextProvider>,
  );
  return { ...view, router, client };
}
