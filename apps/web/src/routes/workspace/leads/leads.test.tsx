import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { LeadAnswer } from '@showflow/shared';

import type { CalendarAppointment, LeadDetail, LeadListItem } from '../../../api/types';
import { LOCATION_IDS, LOCATIONS, makeMe, mockApi, ok, renderApp } from '../../../test/utils';

const ANNA: LeadListItem = {
  id: 'lead-anna',
  name: 'Anna Schmidt',
  email: 'anna@example.com',
  phone: '+491701234567',
  status: 'new',
  locationId: LOCATION_IDS.hamburg,
  locationName: 'Hamburg',
  channel: 'google',
  channelType: 'paid',
  interest: 'Küche',
  preferredDate: '2027-01-15',
  timeWindow: 'afternoon',
  preferredTime: null,
  duplicateOfLeadId: null,
  acknowledgedAt: null,
  escalatedAt: null,
  createdAt: '2026-12-21T09:30:00Z',
};

const BEN: LeadListItem = {
  ...ANNA,
  id: 'lead-ben',
  name: 'Ben Koch',
  status: 'contacted',
  channel: 'direct',
  channelType: 'direct',
  timeWindow: null,
  preferredTime: '15:00',
  duplicateOfLeadId: 'lead-old',
  acknowledgedAt: '2026-12-20T10:00:00Z',
};

const DETAIL: LeadDetail = {
  lead: {
    ...ANNA,
    timezone: 'Europe/Berlin',
    locale: 'de',
    utmSource: 'google',
    utmMedium: 'cpc',
    utmCampaign: 'kuechen-winter',
    utmContent: null,
    utmTerm: null,
    gclid: 'Cj0KCQ',
    fbclid: null,
    referrer: null,
    landingPage: 'https://www.kuechenstudio-weber.example/',
    duplicateOf: null,
    repeatCount: 0,
    acknowledgedBy: null,
    interestLabel: null,
    answers: [],
  },
  sales: [
    {
      id: 's-1',
      orderNo: 'A-7',
      amountCents: 849900,
      soldOn: '2026-12-10',
      cancelled: false,
    },
  ],
  consents: [
    {
      kind: 'privacy',
      granted: true,
      text: 'Ich stimme der Verarbeitung zu.',
      documentUrl: null,
      source: 'widget',
      createdAt: '2026-12-21T09:30:00Z',
    },
  ],
  events: [
    {
      id: 'e1',
      type: 'created',
      data: {},
      actorName: null,
      createdAt: '2026-12-21T09:30:00Z',
    },
  ],
  notifications: [
    {
      id: 'n1',
      kind: 'new_lead',
      channel: 'email',
      status: 'sent',
      recipient: 'staff',
      recipientName: 'Lars Becker',
      scheduledFor: '2026-12-21T09:30:00Z',
      sentAt: '2026-12-21T09:30:05Z',
      createdAt: '2026-12-21T09:30:00Z',
    },
  ],
  appointments: [],
  followUps: [],
};

const page = (leads: LeadListItem[]) => ({ leads, total: leads.length, page: 1, pageSize: 50 });

describe('leads workspace', () => {
  it('lists leads and keeps filters in the URL', async () => {
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /leads': ok(page([ANNA, BEN])),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/leads');

    const anna = await screen.findByRole('row', { name: /Anna Schmidt/ });
    expect(anna).toHaveTextContent('Neu');
    expect(anna).toHaveTextContent('Hamburg');
    expect(anna).toHaveTextContent('Offen');
    const ben = screen.getByRole('row', { name: /Ben Koch/ });
    expect(ben).toHaveTextContent('Wiederholt');
    expect(ben).toHaveTextContent('15.01.2027, 15:00');
    expect(ben).toHaveTextContent('Bestätigt');
    expect(screen.getByText('1–2 von 2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Wiederholte ausblenden' }));
    await waitFor(() => expect(router.state.location.search).toContain('repeats=hide'));
    await waitFor(() =>
      expect(
        calls.some((c) => c.path.startsWith('/leads?') && c.path.includes('duplicates=exclude')),
      ).toBe(true),
    );

    await user.click(screen.getByRole('button', { name: /Typ/ }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Bezahlt' }));
    await waitFor(() => expect(calls.some((c) => c.path.includes('channelType=paid'))).toBe(true));
  });

  it('opens the drawer, acknowledges and changes the status', async () => {
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('store_lead')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /leads': ok(page([ANNA])),
      'GET /leads/lead-anna': ok(DETAIL),
      'POST /leads/lead-anna/acknowledge': ok({
        ...DETAIL,
        lead: { ...DETAIL.lead, acknowledgedAt: '2026-12-21T10:00:00Z', acknowledgedBy: 'Lars' },
      }),
      'PATCH /leads/lead-anna': (body) =>
        ok({ ...DETAIL, lead: { ...DETAIL.lead, ...(body as object) } }),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/leads');

    await user.click(await screen.findByRole('row', { name: /Anna Schmidt/ }));
    expect(router.state.location.search).toContain('lead=lead-anna');
    const drawer = await screen.findByRole('dialog', { name: /Anna Schmidt/ });
    expect(within(drawer).getByText('kuechen-winter')).toBeInTheDocument();
    expect(within(drawer).getByText(/Neue Anfrage per E-Mail an Lars Becker/)).toBeInTheDocument();

    await user.click(within(drawer).getByRole('button', { name: 'Anfrage bestätigen' }));
    expect(await within(drawer).findByText(/Bestätigt von Lars/)).toBeInTheDocument();

    const steps = within(drawer).getByRole('group', { name: 'Status' });
    await user.click(within(steps).getByRole('button', { name: 'Kontaktiert' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ status: 'contacted' }),
    );
    // Owner-only data actions are hidden for store leads.
    expect(within(drawer).queryByRole('button', { name: 'Daten exportieren' })).toBeNull();
  });

  it('keeps the list usable beside an open request, and unsent notes with it', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    mockApi({
      'GET /auth/me': ok(makeMe('store_lead')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /leads': ok(page([ANNA, BEN])),
      'GET /leads/lead-anna': ok(DETAIL),
      'GET /leads/lead-ben': ok({ ...DETAIL, lead: { ...DETAIL.lead, ...BEN } }),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/leads?lead=lead-anna');

    const panel = await screen.findByRole('complementary', { name: 'Anna Schmidt' });
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.type(within(panel).getByLabelText(/Notiz/), 'Ruft morgen an');

    await user.click(screen.getByRole('row', { name: /Ben Koch/ }));
    const other = await screen.findByRole('complementary', { name: 'Ben Koch' });
    expect(within(other).getByLabelText(/Notiz/)).toHaveValue('');

    await user.click(screen.getByRole('row', { name: /Anna Schmidt/ }));
    const back = await screen.findByRole('complementary', { name: 'Anna Schmidt' });
    expect(within(back).getByLabelText(/Notiz/)).toHaveValue('Ruft morgen an');

    // Escape is for the dialog on top, also when the focus fell out of it.
    await user.click(screen.getByRole('button', { name: 'Neue Anfrage' }));
    await screen.findByRole('dialog', { name: 'Neue Anfrage' });
    (document.activeElement as HTMLElement).blur();
    await user.keyboard('{Escape}');
    expect(router.state.location.search).toBe('?lead=lead-anna');
    const dialog = screen.getByRole('dialog', { name: 'Neue Anfrage' });
    await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));

    await user.keyboard('{Escape}');
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(screen.queryByRole('complementary', { name: 'Anna Schmidt' })).toBeNull();
  });

  it('keeps what is typed when the window gets smaller', async () => {
    const media = { matches: true, listeners: new Set<() => void>() };
    vi.stubGlobal('matchMedia', () => ({
      matches: media.matches,
      addEventListener: (_type: string, listener: () => void) => media.listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) =>
        media.listeners.delete(listener),
    }));
    mockApi({
      'GET /auth/me': ok(makeMe('store_lead')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /leads': ok(page([ANNA])),
      'GET /leads/lead-anna': ok(DETAIL),
    });
    const user = userEvent.setup();
    const resize = (matches: boolean) =>
      act(() => {
        media.matches = matches;
        media.listeners.forEach((listener) => listener());
      });
    renderApp('/leads');

    await user.click(await screen.findByRole('button', { name: 'Neue Anfrage' }));
    const name = within(screen.getByRole('dialog')).getByLabelText(/Name/);
    await user.type(name, 'Dora Lang');
    resize(false);
    expect(name).toBeInTheDocument();
    expect(name).toHaveValue('Dora Lang');
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await user.click(await screen.findByRole('button', { name: 'Verwerfen' }));

    resize(true);
    await user.click(screen.getByRole('row', { name: /Anna Schmidt/ }));
    const panel = await screen.findByRole('complementary', { name: 'Anna Schmidt' });
    await user.click(within(panel).getByRole('button', { name: 'Als abgesagt markieren' }));
    const reason = within(panel).getByLabelText(/Grund/);
    expect(reason).toHaveFocus();
    await user.type(reason, 'Umzug');
    resize(false);
    expect(reason).toBeInTheDocument();
    expect(reason).toHaveValue('Umzug');
  });

  it('shows the answers of a request', async () => {
    const answer = (type: LeadAnswer['type'], label: string, value: LeadAnswer['value']) => ({
      fieldId: `f_${label}`,
      type,
      label,
      value,
    });
    mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /leads': ok(page([ANNA])),
      'GET /leads/lead-anna': ok({
        ...DETAIL,
        lead: {
          ...DETAIL.lead,
          answers: [
            answer('number', 'Budget', 15000),
            answer('date', 'Umzug', '2027-03-01'),
            answer('multiselect', 'Fronten', ['Matt', 'Holz']),
            answer('checkbox', 'Altküche', false),
            answer('text', 'Wünsche', null),
          ],
        },
      }),
    });
    renderApp('/leads?lead=lead-anna');

    const drawer = await screen.findByRole('dialog', { name: /Anna Schmidt/ });
    const value = (label: string) =>
      within(drawer).getByText(label).parentElement!.querySelector('dd')!.textContent;
    expect(value('Budget')).toBe('15.000');
    expect(value('Umzug')).toBe('01.03.2027');
    expect(value('Fronten')).toBe('Matt, Holz');
    expect(value('Altküche')).toBe('Nein');
    expect(value('Wünsche')).toBe('•••');
  });

  it('books an appointment in the branch time zone', async () => {
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /leads': ok(page([ANNA])),
      'GET /leads/lead-anna': ok(DETAIL),
      'POST /appointments': { status: 201, body: { appointment: { id: 'a1' } } },
    });
    const user = userEvent.setup();
    renderApp('/leads?lead=lead-anna');

    const drawer = await screen.findByRole('dialog', { name: /Anna Schmidt/ });
    await user.click(within(drawer).getByRole('button', { name: 'Termin planen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Termin planen' });
    // Prefilled from the preferred day and the start of the afternoon window.
    expect(within(dialog).getByLabelText(/Datum/)).toHaveValue('2027-01-15');
    expect(within(dialog).getByLabelText(/Beginn/)).toHaveValue('14:00');
    await user.click(within(dialog).getByRole('button', { name: 'Termin planen' }));

    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        leadId: 'lead-anna',
        locationId: LOCATION_IDS.hamburg,
        startsAt: '2027-01-15T13:00:00.000Z',
        endsAt: '2027-01-15T14:00:00.000Z',
        note: null,
        notifyCustomer: true,
      }),
    );
  });

  it('suggests a follow-up after the visit and plans it', async () => {
    const visited = { ...DETAIL, lead: { ...DETAIL.lead, status: 'visited' as const } };
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /leads': ok(page([ANNA])),
      'GET /leads/lead-anna': ok(visited),
      'GET /follow-ups/assignees': ok({ assignees: [{ id: 'u-jonas', name: 'Jonas Weber' }] }),
      'POST /follow-ups': (body) => ({
        status: 201,
        body: {
          ...visited,
          followUps: [
            {
              id: 'f1',
              dueTime: null,
              assigneeName: 'Jonas Weber',
              status: 'open',
              ...(body as object),
            },
          ],
        },
      }),
    });
    const user = userEvent.setup();
    renderApp('/leads?lead=lead-anna');
    const drawer = await screen.findByRole('dialog', { name: /Anna Schmidt/ });
    expect(within(drawer).getByText(/Der Besuch hat stattgefunden/)).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Wiedervorlage planen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Wiedervorlage planen' });
    await user.type(within(dialog).getByLabelText(/Notiz/), 'Angebot nachfassen');
    await user.click(within(dialog).getByRole('button', { name: 'Wiedervorlage planen' }));

    expect(await within(drawer).findByText(/Jonas Weber · Angebot nachfassen/)).toBeInTheDocument();
    expect(within(drawer).queryByText(/Der Besuch hat stattgefunden/)).toBeNull();
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      leadId: 'lead-anna',
      note: 'Angebot nachfassen',
      assigneeUserId: 'u-jonas',
    });
  });

  it('shows the board by status', async () => {
    mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /leads': ok(page([ANNA])),
      'GET /leads/board': ok({
        columns: [
          { status: 'new', total: 1, leads: [ANNA] },
          { status: 'contacted', total: 51, leads: [BEN] },
        ],
      }),
    });
    renderApp('/leads?view=board');

    const column = await screen.findByRole('region', { name: 'Kontaktiert' });
    expect(within(column).getByText('Ben Koch')).toBeInTheDocument();
    expect(within(column).getByText(/50 weitere/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Neu' })).toHaveTextContent('Anna Schmidt');
  });

  it('does not apply the hidden status filter to the board and links full columns to the table', async () => {
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /leads': ok(page([BEN])),
      'GET /leads/board': ok({ columns: [{ status: 'contacted', total: 51, leads: [BEN] }] }),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/leads?view=board&status=sale');

    const column = await screen.findByRole('region', { name: 'Kontaktiert' });
    expect(calls.find((c) => c.path.startsWith('/leads/board'))!.path).not.toContain('status=');

    await user.click(within(column).getByRole('button', { name: 'In der Tabelle anzeigen' }));
    await waitFor(() => expect(router.state.location.search).toBe('?status=contacted'));
  });

  it('offers a reset when the filters match nothing', async () => {
    mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /leads': ok(page([])),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/leads?status=sale&q=xyz');

    expect(await screen.findByText('Keine Treffer')).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('xyz');
    await user.click(screen.getAllByRole('button', { name: 'Filter zurücksetzen' })[0]!);
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });

  it('asks before it cancels an appointment', async () => {
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /leads': ok(page([ANNA])),
      'GET /leads/lead-anna': ok({
        ...DETAIL,
        events: [
          {
            id: 'e2',
            type: 'appointment_scheduled',
            data: { appointmentId: 'a1', startsAt: '2027-01-15T13:00:00Z' },
            actorName: null,
            createdAt: '2026-12-21T09:30:00Z',
          },
        ],
        appointments: [
          {
            id: 'a1',
            locationId: LOCATION_IDS.hamburg,
            locationName: 'Hamburg',
            timezone: 'America/New_York',
            startsAt: '2027-01-15T13:00:00Z',
            endsAt: '2027-01-15T14:00:00Z',
            status: 'scheduled',
            note: null,
          },
        ],
      }),
      'PATCH /appointments/a1': ok({ appointment: { id: 'a1' } }),
    });
    const user = userEvent.setup();
    renderApp('/leads?lead=lead-anna');

    const drawer = await screen.findByRole('dialog', { name: /Anna Schmidt/ });
    // Start and end both in the zone of the branch.
    expect(within(drawer).getByText('15.01.2027, 08:00–09:00')).toBeInTheDocument();
    expect(within(drawer).getByText(/Termin.*15\.01\.2027, 08:00$/)).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Terminaktionen' }));
    await user.click(screen.getByRole('menuitem', { name: 'Termin absagen' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Termin absagen?' });
    expect(confirm).toHaveTextContent('15.01.2027, 08:00');
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);

    await user.click(within(confirm).getByRole('button', { name: 'Termin absagen' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
        status: 'cancelled',
        notifyCustomer: true,
      }),
    );
  });
});

describe('interest in the request drawer', () => {
  it.each([
    ['Welcher Raum?', 'Welcher Raum?'],
    [null, 'Interesse'],
  ])('is labelled as the form asked it (%s)', async (interestLabel, shown) => {
    mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /leads': ok({ leads: [ANNA], total: 1, page: 1, pageSize: 50 }),
      'GET /leads/lead-anna': ok({ ...DETAIL, lead: { ...DETAIL.lead, interestLabel } }),
    });
    renderApp('/leads?lead=lead-anna');
    const term = await screen.findByText(shown, { selector: 'dt' });
    expect(term.nextElementSibling).toHaveTextContent('Küche');
  });
});

describe('appointments calendar', () => {
  const appointment: CalendarAppointment = {
    id: 'a1',
    leadId: 'lead-anna',
    locationId: LOCATION_IDS.berlin,
    locationName: 'Berlin',
    timezone: 'Europe/Berlin',
    startsAt: '2027-01-15T13:00:00Z',
    endsAt: '2027-01-15T14:00:00Z',
    rescheduleRequestedAt: '2026-12-20T10:00:00Z',
    rescheduleDay: '2099-02-01',
    rescheduleWindow: 'morning',
    rescheduleMessage: 'Bitte früh',
    status: 'scheduled',
    note: null,
    leadStatus: 'appointment',
    interest: null,
    name: 'Anna Schmidt',
    email: 'anna@example.com',
    phone: '+491701234567',
  };

  it('shows the week of a branch', async () => {
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /appointments': ok({ appointments: [appointment] }),
    });
    renderApp('/appointments?week=2027-01-11');

    expect(
      await screen.findByRole('button', {
        name: /14:00–15:00, Anna Schmidt, Andere Zeit gewünscht/,
      }),
    ).toBeInTheDocument();
    const request = calls.find((c) => c.path.startsWith('/appointments'))!;
    expect(request.path).toContain('from=2027-01-10T23%3A00%3A00.000Z');
    expect(request.path).toContain(`locationId=${LOCATION_IDS.berlin}`);
  });

  it('asks before changes to an appointment are dropped', async () => {
    mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /appointments': ok({ appointments: [appointment] }),
      'GET /leads': ok(page([ANNA])),
      'GET /leads/lead-anna': ok(DETAIL),
    });
    const user = userEvent.setup();
    renderApp('/appointments?week=2027-01-11');
    const open = async () => {
      await user.click(await screen.findByRole('button', { name: /14:00–15:00, Anna Schmidt/ }));
      return screen.findByRole('dialog', { name: 'Termin ändern' });
    };

    // Nothing changed: closes at once.
    await open();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();

    const dialog = await open();
    expect(dialog).toHaveTextContent(/01.02.2099, Vormittag.*Bitte früh/);
    const note = within(dialog).getByLabelText(/Notiz/);
    await user.type(note, 'Bringt Grundriss mit');
    const ways = [
      () => user.click(dialog.previousElementSibling!),
      () => user.keyboard('{Escape}'),
      () => user.click(within(dialog).getByRole('button', { name: 'Abbrechen' })),
      () => user.click(within(dialog).getByRole('button', { name: 'Anfrage öffnen' })),
    ];
    for (const leave of ways) {
      await user.click(note);
      await leave();
      const question = screen.getByRole('alertdialog', { name: 'Änderungen verwerfen?' });
      await user.click(within(question).getByRole('button', { name: 'Abbrechen' }));
      expect(note).toHaveValue('Bringt Grundriss mit');
    }

    // Agreeing goes where the user wanted to go.
    await user.click(within(dialog).getByRole('button', { name: 'Anfrage öffnen' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Verwerfen' }),
    );
    expect(await screen.findByRole('dialog', { name: /Anna Schmidt/ })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Termin ändern' })).toBeNull();
  });
});
