import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { PRODUCT_NAME } from './config/product';
import { fail, makeMe, mockApi, ok, renderApp, TENANT } from './test/utils';

describe('authentication', () => {
  it('sends signed-out users to the login page and back to where they wanted to go', async () => {
    const me = makeMe('owner');
    const { calls } = mockApi({
      'GET /auth/me': fail(401, 'unauthorized'),
      'POST /auth/login': ok(me),
      'GET /roles': ok({ roles: [] }),
      'GET /members': ok({ members: [] }),
      'GET /invitations': ok({ invitations: [] }),
      'GET /locations': ok({ locations: [] }),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/settings/users?view=1');

    expect(await screen.findByRole('heading', { name: 'Anmelden' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.search).toBe(
      `?next=${encodeURIComponent('/settings/users?view=1')}`,
    );
    expect(screen.getByText(PRODUCT_NAME)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/E-Mail/), ' jonas.weber@kuechenstudio-weber.example ');
    await user.type(screen.getByLabelText(/Passwort/), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Anmelden' }));

    expect(await screen.findByRole('heading', { name: 'Benutzer' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/settings/users');
    expect(calls.find((c) => c.method === 'POST')).toEqual({
      method: 'POST',
      path: '/auth/login',
      body: { email: 'jonas.weber@kuechenstudio-weber.example', password: 'correct horse battery' },
    });
  });

  it('sends same-origin requests with cookies', async () => {
    const { fetchMock } = mockApi({ 'GET /auth/me': fail(401, 'unauthorized') });
    renderApp('/login');
    await screen.findByRole('heading', { name: 'Anmelden' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/me',
      expect.objectContaining({ credentials: 'same-origin', method: 'GET' }),
    );
  });

  it('shows a clear message for wrong credentials and rate limits', async () => {
    let attempts = 0;
    mockApi({
      'GET /auth/me': fail(401, 'unauthorized'),
      'POST /auth/login': () =>
        ++attempts === 1 ? fail(401, 'invalid_credentials') : fail(429, 'rate_limited'),
    });
    const user = userEvent.setup();
    renderApp('/login');

    await user.type(await screen.findByLabelText(/E-Mail/), 'a@example.com');
    await user.type(screen.getByLabelText(/Passwort/), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Anmelden' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'E-Mail-Adresse oder Passwort ist falsch.',
    );

    await user.click(screen.getByRole('button', { name: 'Anmelden' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Zu viele Versuche'));
  });

  it('does not follow an absolute next URL after login', async () => {
    mockApi({
      'GET /auth/me': fail(401, 'unauthorized'),
      'POST /auth/login': ok(makeMe('store_lead')),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/login?next=https%3A%2F%2Fevil.example');
    await user.type(await screen.findByLabelText(/E-Mail/), 'lars@example.com');
    await user.type(screen.getByLabelText(/Passwort/), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Anmelden' }));
    // Store leads land on their first page, the request list.
    await waitFor(() => expect(router.state.location.pathname).toBe('/leads'));
  });

  it('signs out and returns to the login page', async () => {
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('marketing')),
      'POST /auth/logout': { status: 204 },
    });
    const user = userEvent.setup();
    const { router } = renderApp('/overview');
    await user.click(await screen.findByRole('button', { name: /Benutzermenü/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Abmelden' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(calls.some((c) => c.method === 'POST' && c.path === '/auth/logout')).toBe(true);
  });
});

describe('role-based navigation', () => {
  it('shows marketing only its modules and blocks other pages', async () => {
    mockApi({ 'GET /auth/me': ok(makeMe('marketing')) });
    const { router } = renderApp('/');

    const nav = await screen.findByRole('navigation', { name: 'Hauptnavigation' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/overview'));
    const links = within(nav)
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(links).toEqual(['Übersicht', 'Berichte', 'Form Builder', 'Werbekonten']);

    await router.navigate('/settings/users');
    expect(await screen.findByRole('heading', { name: 'Kein Zugriff' })).toBeInTheDocument();
  });

  it('gives owners the setup section', async () => {
    mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /roles': ok({ roles: [] }),
    });
    renderApp('/settings/roles');
    const nav = await screen.findByRole('navigation', { name: 'Hauptnavigation' });
    expect(within(nav).getByText('Einrichtung')).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Audit-Log' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Rollen' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('switches the workspace and starts from a clean cache', async () => {
    const other = { id: 't-brandt', name: 'Möbelhaus Brandt', slug: 'moebelhaus-brandt' };
    const me = makeMe('owner', { tenants: [TENANT, other] });
    const { calls } = mockApi({
      'GET /auth/me': ok(me),
      'POST /auth/switch-tenant': ok({
        ...makeMe('store_lead'),
        tenant: other,
        tenants: [TENANT, other],
      }),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/overview');
    await user.click(await screen.findByRole('button', { name: /Arbeitsbereich wechseln/ }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Möbelhaus Brandt' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/leads'));
    expect(calls.find((c) => c.path === '/auth/switch-tenant')?.body).toEqual({
      tenantId: 't-brandt',
    });
    expect(screen.getAllByText('Möbelhaus Brandt').length).toBeGreaterThan(0);
  });

  it('opens the command palette with Ctrl+K and jumps to a page', async () => {
    mockApi({ 'GET /auth/me': ok(makeMe('marketing')) });
    const user = userEvent.setup();
    const { router } = renderApp('/overview');
    await screen.findByRole('navigation', { name: 'Hauptnavigation' });

    await user.keyboard('{Control>}k{/Control}');
    const input = await screen.findByRole('combobox', { name: 'Seite suchen …' });
    expect(input).toHaveFocus();
    await user.type(input, 'werbe');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings/ad-accounts'));
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('opens the navigation drawer from the page header on phones', async () => {
    mockApi({ 'GET /auth/me': ok(makeMe('marketing')) });
    const user = userEvent.setup();
    renderApp('/overview');
    await user.click(await screen.findByRole('button', { name: 'Navigation öffnen' }));
    const drawer = screen.getByRole('dialog', { name: 'Hauptnavigation' });
    expect(within(drawer).getByRole('link', { name: 'Berichte' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
