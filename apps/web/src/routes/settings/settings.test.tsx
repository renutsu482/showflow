import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import {
  fail,
  LOCATION_IDS,
  LOCATIONS,
  makeMe,
  makeRole,
  MEMBERS,
  mockApi,
  ok,
  renderApp,
} from '../../test/utils';

const ROLES = [
  makeRole('owner'),
  makeRole('manager'),
  makeRole('store_lead'),
  makeRole('marketing'),
];
const OPTIONS = [
  { id: 'm-lars', name: 'Lars Petersen', hasPhone: false },
  { id: 'm-miriam', name: 'Miriam Schulz', hasPhone: true },
  { id: 'm-sabine', name: 'Sabine Krüger', hasPhone: true },
];

describe('locations', () => {
  it('lists locations with their contacts', async () => {
    mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /members/options': ok({ members: OPTIONS }),
    });
    renderApp('/settings/locations');

    const table = await screen.findByRole('table', { name: 'Standorte' });
    const hamburg = await within(table).findByRole('row', { name: /Hamburg/ });
    await waitFor(() => expect(hamburg).toHaveTextContent('Lars Petersen'));
    expect(hamburg).toHaveTextContent('Miriam Schulz');
    expect(hamburg).toHaveTextContent('Jungfernstieg 1, 20095 Hamburg');
    expect(hamburg).toHaveTextContent('15 Min.');
  });

  it('creates a location and shows a duplicate name on the field', async () => {
    let attempts = 0;
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /members/options': ok({ members: OPTIONS }),
      'POST /locations': () =>
        ++attempts === 1
          ? fail(409, 'name_taken')
          : { status: 201, body: { location: { ...LOCATIONS[0], id: 'l-koeln', name: 'Köln' } } },
    });
    const user = userEvent.setup();
    renderApp('/settings/locations');

    await user.click(await screen.findByRole('button', { name: 'Standort anlegen' }));
    const drawer = screen.getByRole('dialog', { name: 'Neuer Standort' });

    await user.click(within(drawer).getByRole('button', { name: 'Speichern' }));
    expect(within(drawer).getByLabelText(/^Name/)).toHaveAccessibleDescription('Pflichtfeld.');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.type(within(drawer).getByLabelText(/^Name/), 'Berlin');
    await user.selectOptions(within(drawer).getByLabelText(/^Filialleitung/), 'm-sabine');
    const minutes = within(drawer).getByLabelText(/Eskalation nach/);
    await user.clear(minutes);
    await user.type(minutes, '30');
    // Reminders: one day before is the default; add three hours before.
    await user.click(within(drawer).getByRole('button', { name: 'Erinnerung hinzufügen' }));
    const second = within(drawer).getByLabelText('Erinnerung 2: Anzahl');
    await user.clear(second);
    await user.click(within(drawer).getByRole('button', { name: 'Speichern' }));
    expect(within(drawer).getByText(/von 1 Stunde bis 14 Tagen/)).toBeInTheDocument();
    await user.type(second, '3');
    await user.click(within(drawer).getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(within(drawer).getByLabelText(/^Name/)).toHaveAccessibleDescription(
        'Ein Standort mit diesem Namen existiert bereits.',
      ),
    );

    await user.clear(within(drawer).getByLabelText(/^Name/));
    await user.type(within(drawer).getByLabelText(/^Name/), 'Köln');
    await user.click(within(drawer).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.filter((c) => c.method === 'POST').at(-1)?.body).toEqual({
      name: 'Köln',
      street: '',
      postalCode: '',
      city: '',
      country: 'DE',
      timezone: 'Europe/Berlin',
      leadContactMembershipId: 'm-sabine',
      backupContactMembershipId: null,
      escalationMinutes: 30,
      reminderHours: [24, 3],
      phone: '',
      photoUrl: '',
      wishDays: [1, 2, 3, 4, 5, 6],
      wishTimes: ['10:00', '12:00', '14:00', '16:00'],
    });
  });

  it('sets zone and wish times of a branch abroad', async () => {
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /members/options': ok({ members: OPTIONS }),
      [`PATCH /locations/${LOCATIONS[0]!.id}`]: ok({ location: LOCATIONS[0] }),
    });
    const user = userEvent.setup();
    renderApp('/settings/locations');
    await user.click(await screen.findByText('Berlin'));
    const drawer = screen.getByRole('dialog', { name: 'Berlin' });
    await user.selectOptions(within(drawer).getByLabelText('Land'), 'US');
    const zone = within(drawer).getByLabelText('Zeitzone');
    expect(zone).toHaveValue('America/New_York');
    expect(within(zone).getAllByRole('option')).toHaveLength(7);

    await user.click(within(drawer).getByRole('checkbox', { name: 'Samstag' }));
    await user.click(within(drawer).getByRole('button', { name: '12:00 entfernen' }));
    const time = within(drawer).getByLabelText('Neue Uhrzeit');
    await user.type(time, '09:30');
    await user.click(within(drawer).getByRole('button', { name: 'Uhrzeit hinzufügen' }));
    // Typed, but not added: saving must not lose it.
    await user.type(time, '18:00');
    await user.click(within(drawer).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({
      country: 'US',
      timezone: 'America/New_York',
      wishDays: [1, 2, 3, 4, 5],
      wishTimes: ['09:30', '10:00', '14:00', '16:00', '18:00'],
    });
  });

  it('warns about a missing branch lead and asks before it drops changes', async () => {
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({
        locations: [{ ...LOCATIONS[0]!, leadContactMembershipId: null }],
      }),
      'GET /members/options': ok({ members: OPTIONS }),
    });
    const user = userEvent.setup();
    renderApp('/settings/locations');

    const row = await screen.findByRole('row', { name: /Berlin/ });
    expect(row).toHaveTextContent('Nicht festgelegt');
    await user.click(row);
    const drawer = screen.getByRole('dialog', { name: 'Berlin' });
    expect(within(drawer).getByLabelText(/^Filialleitung/)).toHaveAccessibleDescription(
      /sofort an Vertretung und Inhaber/,
    );

    // The same person in both roles is refused.
    await waitFor(() => expect(within(drawer).getByLabelText(/^Vertretung/)).toBeEnabled());
    await user.selectOptions(within(drawer).getByLabelText(/^Filialleitung/), 'm-sabine');
    await user.selectOptions(within(drawer).getByLabelText(/^Vertretung/), 'm-sabine');
    await user.click(within(drawer).getByRole('button', { name: 'Speichern' }));
    expect(within(drawer).getByLabelText(/^Vertretung/)).toHaveAccessibleDescription(
      /verschiedene Personen/,
    );
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);

    await user.click(within(drawer).getByRole('button', { name: 'Abbrechen' }));
    const confirm = screen.getByRole('alertdialog', { name: 'Änderungen verwerfen?' });
    await user.click(within(confirm).getByRole('button', { name: 'Verwerfen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('confirms before deleting a location', async () => {
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /members/options': ok({ members: OPTIONS }),
      [`DELETE /locations/${LOCATION_IDS.berlin}`]: { status: 204 },
    });
    const user = userEvent.setup();
    renderApp('/settings/locations');

    await user.click(await screen.findByRole('row', { name: /Berlin/ }));
    await user.click(screen.getByRole('button', { name: 'Löschen' }));
    const confirm = screen.getByRole('alertdialog', { name: 'Standort löschen?' });
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await user.click(within(confirm).getByRole('button', { name: 'Löschen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true);
  });
});

describe('users', () => {
  const handlers = (key: 'owner' | 'manager' = 'owner') => ({
    'GET /auth/me': ok(makeMe(key)),
    'GET /members': ok({ members: MEMBERS }),
    'GET /invitations': ok({ invitations: [] }),
    'GET /roles': ok({ roles: ROLES }),
    'GET /locations': ok({ locations: LOCATIONS }),
  });

  it('keeps your own membership read-only', async () => {
    mockApi(handlers());
    const user = userEvent.setup();
    renderApp('/settings/users');

    const own = await screen.findByRole('row', { name: /Jonas Weber/ });
    expect(own).toHaveTextContent('Sie');
    expect(own).toHaveTextContent('Alle Standorte');
    await user.click(own);
    const drawer = screen.getByRole('dialog', { name: 'Jonas Weber' });
    expect(within(drawer).getByText(/eigene Rolle/)).toBeInTheDocument();
    expect(within(drawer).getByLabelText(/^Rolle/)).toBeDisabled();
    expect(within(drawer).queryByRole('button', { name: 'Speichern' })).not.toBeInTheDocument();
  });

  it('changes the locations of a store lead', async () => {
    const { calls } = mockApi({ ...handlers(), 'PATCH /members/m-lars': { status: 204 } });
    const user = userEvent.setup();
    renderApp('/settings/users');

    const row = await screen.findByRole('row', { name: /Lars Petersen/ });
    await waitFor(() => expect(row).toHaveTextContent('Hamburg'));
    await user.click(row);
    const drawer = screen.getByRole('dialog', { name: 'Lars Petersen' });
    await user.click(within(drawer).getByRole('checkbox', { name: 'Berlin' }));
    await user.click(within(drawer).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
      roleId: 'r-store_lead',
      locationIds: [LOCATION_IDS.hamburg, LOCATION_IDS.berlin],
    });
  });

  it('names the branches a removed member is the contact of, and asks before it drops changes', async () => {
    mockApi(handlers());
    const user = userEvent.setup();
    renderApp('/settings/users');

    await user.click(await screen.findByRole('row', { name: /Lars Petersen/ }));
    const drawer = screen.getByRole('dialog', { name: 'Lars Petersen' });
    await user.click(within(drawer).getByRole('button', { name: 'Entfernen' }));
    const remove = screen.getByRole('alertdialog', { name: 'Lars Petersen entfernen?' });
    expect(remove).toHaveTextContent('eingetragen für: Hamburg.');
    await user.click(within(remove).getByRole('button', { name: 'Abbrechen' }));

    await user.click(within(drawer).getByRole('checkbox', { name: 'Berlin' }));
    await user.click(within(drawer).getByRole('button', { name: 'Abbrechen' }));
    const discard = screen.getByRole('alertdialog', { name: 'Änderungen verwerfen?' });
    await user.click(within(discard).getByRole('button', { name: 'Verwerfen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('sends an open invitation again', async () => {
    const invitation = {
      id: 'i-1',
      email: 'neu@kuechenstudio-weber.example',
      roleId: ROLES[0]!.id,
      locationIds: [],
      locale: 'de',
      expiresAt: '2027-01-05T10:00:00Z',
      createdAt: '2026-12-22T10:00:00Z',
    };
    const { calls } = mockApi({
      ...handlers(),
      'GET /invitations': ok({ invitations: [invitation] }),
      'POST /invitations': { status: 201, body: { invitation } },
    });
    const user = userEvent.setup();
    renderApp('/settings/users');

    await user.click(await screen.findByRole('button', { name: /Offene Einladungen/ }));
    await user.click(await screen.findByRole('button', { name: /erneut senden/ }));
    expect(await screen.findByText(/wurde erneut gesendet/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      email: invitation.email,
      roleId: invitation.roleId,
      locationIds: [],
      locale: 'de',
    });
  });

  it('invites a store lead only with at least one location', async () => {
    const { calls } = mockApi({
      ...handlers(),
      'POST /invitations': { status: 201, body: { invitation: {} } },
    });
    const user = userEvent.setup();
    renderApp('/settings/users');

    await user.click(await screen.findByRole('button', { name: 'Einladen' }));
    const drawer = screen.getByRole('dialog', { name: 'Benutzer einladen' });
    expect(within(drawer).getByLabelText(/^Rolle/)).toHaveValue('r-store_lead');
    // Only owners may invite owners; the option is offered to owners.
    expect(within(drawer).getByRole('option', { name: 'Inhaber' })).toBeEnabled();

    await user.type(
      within(drawer).getByLabelText(/^E-Mail/),
      'aylin.demir@kuechenstudio-weber.example',
    );
    await user.click(within(drawer).getByRole('button', { name: 'Einladung senden' }));
    expect(within(drawer).getByText('Wählen Sie mindestens einen Standort.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(within(drawer).getByRole('checkbox', { name: 'Berlin' }));
    await user.click(within(drawer).getByRole('button', { name: 'Einladung senden' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Die Einladung an aylin.demir@kuechenstudio-weber.example wurde gesendet.',
    );
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      email: 'aylin.demir@kuechenstudio-weber.example',
      roleId: 'r-store_lead',
      locationIds: [LOCATION_IDS.berlin],
      locale: 'de',
    });
  });

  it('does not offer the owner role to non-owners', async () => {
    const hr = makeMe('manager');
    hr.role = {
      ...hr.role!,
      key: null,
      name: 'Personal',
      permissions: { ...hr.role!.permissions, users: 'edit' },
    };
    mockApi({ ...handlers(), 'GET /auth/me': ok(hr) });
    const user = userEvent.setup();
    renderApp('/settings/users');
    await user.click(await screen.findByRole('button', { name: 'Einladen' }));
    expect(screen.getByRole('option', { name: 'Inhaber' })).toBeDisabled();
  });
});

describe('roles', () => {
  it('shows the permission matrix read-only', async () => {
    mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /roles': ok({ roles: ROLES }),
      'GET /members': ok({ members: MEMBERS }),
    });
    renderApp('/settings/roles');
    const table = await screen.findByRole('table', { name: 'Berechtigungen nach Rolle' });
    expect(within(table).getByRole('columnheader', { name: /Inhaber/ })).toHaveTextContent(
      'Ihre Rolle',
    );
    const counts = await within(table).findByRole('row', { name: /^Mitglieder/ });
    expect(
      within(counts)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(ROLES.map((r) => String(MEMBERS.filter((m) => m.roleId === r.id).length)));
    expect(screen.getByRole('link', { name: 'Rollen unter Benutzer zuweisen' })).toHaveAttribute(
      'href',
      '/settings/users',
    );
    const users = within(table).getByRole('row', { name: /^Benutzer/ });
    expect(
      within(users)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['Bearbeiten', 'Kein Zugriff', 'Kein Zugriff', 'Kein Zugriff']);
    const pii = within(table).getByRole('row', { name: /Personenbezogene Daten/ });
    expect(pii).toHaveTextContent('Maskiert');
    expect(screen.queryByRole('button', { name: 'Speichern' })).not.toBeInTheDocument();
  });
});

describe('audit log', () => {
  it('translates actions and loads older entries on demand', async () => {
    const entry = (id: number, action: string) => ({
      id,
      action,
      entityType: 'location',
      entityId: 'a1b2c3d4-0000-0000-0000-000000000000',
      metadata: { name: 'Hamburg' },
      ip: '203.0.113.0',
      userAgent: 'Firefox',
      requestId: `req-${id}`,
      createdAt: '2026-12-21T13:30:00Z',
      actor: { id: 'u-jonas', name: 'Jonas Weber' },
    });
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /audit-log?limit=50': ok({ entries: [entry(9, 'location.updated')], nextBefore: 9 }),
      'GET /audit-log?limit=50&before=9': ok({
        entries: [entry(4, 'future.action')],
        nextBefore: null,
      }),
    });
    const user = userEvent.setup();
    renderApp('/settings/audit-log');

    const first = await screen.findByRole('row', { name: /Standort geändert/ });
    expect(first).toHaveTextContent('21.12.2026, 14:30:00');
    expect(first).toHaveTextContent('Standort · Hamburg');
    await user.click(screen.getByRole('button', { name: 'Mehr laden' }));
    expect(await screen.findByRole('row', { name: /future\.action/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mehr laden' })).not.toBeInTheDocument();
    expect(calls.map((c) => c.path)).toContain('/audit-log?limit=50&before=9');

    await user.click(first);
    expect(within(screen.getByRole('dialog')).getByText('req-9')).toBeInTheDocument();
  });

  it('filters by action and puts the recorded values into words', async () => {
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /members': ok({ members: MEMBERS }),
      'GET /roles': ok({ roles: ROLES }),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /audit-log': ok({
        entries: [
          {
            id: 9,
            action: 'role.updated',
            entityType: 'role',
            entityId: 'r-1',
            metadata: {
              before: { name: 'Aushilfe', permissions: { leads: 'view', forms: 'none' } },
              after: { name: 'Aushilfe', permissions: { leads: 'edit', forms: 'none' } },
            },
            ip: null,
            userAgent: null,
            requestId: null,
            createdAt: '2026-12-21T13:30:00Z',
            actor: null,
          },
          {
            id: 8,
            action: 'member.removed',
            entityType: 'membership',
            entityId: 'm-gone',
            memberName: 'Petra Lang',
            metadata: { userId: 'u-gone', roleId: 'r-gone' },
            ip: null,
            userAgent: null,
            requestId: null,
            createdAt: '2026-12-21T13:00:00Z',
            actor: null,
          },
        ],
        nextBefore: null,
      }),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/settings/audit-log');

    // The membership is gone, the person is still named.
    expect(await screen.findByRole('row', { name: /Mitglied · Petra Lang/ })).toBeInTheDocument();
    await user.click(screen.getByRole('row', { name: /Rolle · Aushilfe/ }));
    // Only what changed.
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText('Rechte: Anfragen: Ansehen → Bearbeiten')).toBeInTheDocument();
    expect(within(drawer).queryByText(/^Name:/)).toBeNull();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Aktion' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Mitglied entfernt' }));
    await waitFor(() =>
      expect(calls.map((c) => c.path)).toContain('/audit-log?limit=50&action=member.removed'),
    );
    expect(router.state.location.search).toBe('?action=member.removed');
  });

  it('keeps the entries and says so when loading older ones fails', async () => {
    mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /audit-log?limit=50': ok({
        entries: [
          {
            id: 9,
            action: 'lead.updated',
            entityType: 'lead',
            entityId: 'a1b2c3d4-0000-0000-0000-000000000000',
            metadata: { changes: { status: 'contacted' } },
            ip: null,
            userAgent: null,
            requestId: null,
            createdAt: '2026-12-21T13:30:00Z',
            actor: null,
          },
        ],
        nextBefore: 9,
      }),
      'GET /audit-log?limit=50&before=9': fail(403, 'forbidden'),
    });
    const user = userEvent.setup();
    renderApp('/settings/audit-log');

    // Without a recorded name the short id stays.
    const row = await screen.findByRole('row', { name: /Anfrage · a1b2c3d4/ });
    await user.click(screen.getByRole('button', { name: 'Mehr laden' }));
    expect(await screen.findByText('Dafür fehlt Ihnen die Berechtigung.')).toBeInTheDocument();
    expect(row).toBeInTheDocument();

    await user.click(row);
    expect(
      within(screen.getByRole('dialog')).getByRole('link', { name: 'Anfrage öffnen' }),
    ).toHaveAttribute('href', '/leads?lead=a1b2c3d4-0000-0000-0000-000000000000');
  });
});
