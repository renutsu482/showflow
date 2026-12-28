import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { LeadDetail, LeadListItem } from '../../../api/types';
import type { ApiCall } from '../../../test/utils';
import { fail, LOCATION_IDS, LOCATIONS, makeMe, mockApi, ok, renderApp } from '../../../test/utils';

/** A walk-in as the API returns it: no email, no consents, acknowledged on entry. */
const DETAIL: LeadDetail = {
  lead: {
    id: 'lead-eva',
    name: 'Eva Braun',
    email: '',
    phone: '+4940123456',
    status: 'contacted',
    locationId: LOCATION_IDS.hamburg,
    locationName: 'Hamburg',
    channel: 'showroom',
    channelType: 'direct',
    interest: null,
    preferredDate: null,
    timeWindow: null,
    preferredTime: null,
    duplicateOfLeadId: null,
    acknowledgedAt: '2026-12-25T10:00:00Z',
    escalatedAt: null,
    createdAt: '2026-12-25T10:00:00Z',
    timezone: 'Europe/Berlin',
    locale: 'de',
    utmSource: null,
    utmMedium: null,
    utmCampaign: null,
    utmContent: null,
    utmTerm: null,
    gclid: null,
    fbclid: null,
    referrer: null,
    landingPage: null,
    duplicateOf: null,
    repeatCount: 0,
    acknowledgedBy: 'Jonas Weber',
    interestLabel: null,
    answers: [],
  },
  sales: [],
  consents: [],
  events: [
    {
      id: 'e1',
      type: 'created',
      data: { source: 'staff' },
      actorName: 'Jonas Weber',
      createdAt: '2026-12-25T10:00:00Z',
    },
  ],
  notifications: [],
  appointments: [],
  followUps: [],
};

const page = (leads: LeadListItem[]) => ({ leads, total: leads.length, page: 1, pageSize: 50 });

const handlers = (me = makeMe('owner')) => ({
  'GET /auth/me': ok(me),
  'GET /locations': ok({ locations: LOCATIONS }),
  'GET /leads': ok(page([])),
  'GET /leads/lead-eva': ok(DETAIL),
  'POST /leads': { status: 201, body: DETAIL },
});

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Neue Anfrage' }));
  return screen.findByRole('dialog', { name: 'Neue Anfrage' });
}

const posts = (calls: ApiCall[]) => calls.filter((c) => c.method === 'POST');

function viewer() {
  const role = makeMe('owner').role!;
  return makeMe('owner', {
    role: { ...role, permissions: { ...role.permissions, leads: 'view' } },
  });
}

describe('new request by staff', () => {
  it.each([
    ['without edit rights', viewer()],
    [
      'without access to personal data',
      makeMe('owner', { role: { ...makeMe('owner').role!, piiAccess: false } }),
    ],
  ])('is not offered %s', async (_, me) => {
    mockApi(handlers(me));
    renderApp('/leads');
    await screen.findByText('Noch keine Anfragen');
    expect(screen.queryByRole('button', { name: 'Neue Anfrage' })).toBeNull();
  });

  it('asks for a phone number or an email address', async () => {
    const { calls } = mockApi(handlers());
    const user = userEvent.setup();
    renderApp('/leads');

    const dialog = await openDialog(user);
    expect(dialog).toHaveAccessibleDescription(/spätestens am Verkaufstag/);
    await user.type(within(dialog).getByLabelText(/Name/), 'Eva Braun');
    await user.selectOptions(within(dialog).getByLabelText(/Filiale/), LOCATION_IDS.hamburg);
    await user.click(within(dialog).getByRole('button', { name: 'Anfrage anlegen' }));

    expect(within(dialog).getByLabelText(/Telefon/)).toHaveAccessibleDescription(
      'Bitte geben Sie eine Telefonnummer oder eine E-Mail-Adresse an.',
    );
    expect(posts(calls)).toHaveLength(0);
  });

  it('checks the required fields and the form of the contact data', async () => {
    const { calls } = mockApi(handlers());
    const user = userEvent.setup();
    renderApp('/leads');

    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText(/Telefon/), 'abc');
    await user.type(within(dialog).getByLabelText(/E-Mail/), 'eva@');
    await user.click(within(dialog).getByRole('button', { name: 'Anfrage anlegen' }));

    expect(within(dialog).getByLabelText(/Name/)).toHaveAccessibleDescription('Pflichtfeld.');
    expect(within(dialog).getByLabelText(/Filiale/)).toHaveAccessibleDescription('Pflichtfeld.');
    expect(within(dialog).getByLabelText(/Telefon/)).toHaveAccessibleDescription(
      'Bitte geben Sie eine gültige Telefonnummer ein.',
    );
    expect(within(dialog).getByLabelText(/E-Mail/)).toHaveAccessibleDescription(
      'Bitte geben Sie eine gültige E-Mail-Adresse ein.',
    );
    expect(posts(calls)).toHaveLength(0);
  });

  it('creates the request and opens it', async () => {
    const { calls } = mockApi(handlers());
    const user = userEvent.setup();
    const { router } = renderApp('/leads');

    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText(/Name/), ' Eva Braun ');
    await user.type(within(dialog).getByLabelText(/Telefon/), ' 040 123456 ');
    await user.selectOptions(within(dialog).getByLabelText(/Filiale/), LOCATION_IDS.hamburg);
    await user.click(within(dialog).getByRole('button', { name: 'Anfrage anlegen' }));

    const drawer = await screen.findByRole('dialog', { name: /Eva Braun/ });
    expect(router.state.location.search).toBe('?lead=lead-eva');
    expect(screen.queryByRole('dialog', { name: 'Neue Anfrage' })).toBeNull();
    expect(posts(calls).map((c) => c.body)).toEqual([
      {
        name: 'Eva Braun',
        phone: '040 123456',
        email: '',
        locationId: LOCATION_IDS.hamburg,
        source: 'phone',
        interest: null,
        note: null,
      },
    ]);
    // The list is loaded again.
    expect(calls.filter((c) => c.path.startsWith('/leads?')).length).toBeGreaterThan(1);

    // What a staff request looks like.
    const fact = (term: string) =>
      within(drawer).getByText(term, { selector: 'dt' }).nextElementSibling;
    expect(fact('E-Mail')).toHaveTextContent(/^—$/);
    expect(fact('Kanal')).toHaveTextContent('Showroom');
    expect(within(drawer).getByText('Erfasst von Jonas Weber')).toBeInTheDocument();
    expect(within(drawer).queryByText('· Jonas Weber')).toBeNull();
    expect(within(drawer).getByText('Keine Einwilligung erfasst.')).toBeInTheDocument();
  });

  it('shows a missing phone number as not set', async () => {
    mockApi({
      ...handlers(),
      'GET /leads/lead-eva': ok({
        ...DETAIL,
        lead: { ...DETAIL.lead, email: 'e•••@example.com', phone: '' },
      }),
    });
    renderApp('/leads?lead=lead-eva');
    const term = await screen.findByText('Telefon', { selector: 'dt' });
    expect(term.nextElementSibling).toHaveTextContent(/^—$/);
  });

  it('preselects the only branch', async () => {
    mockApi({ ...handlers(), 'GET /locations': ok({ locations: [LOCATIONS[1]] }) });
    const user = userEvent.setup();
    renderApp('/leads');
    const dialog = await openDialog(user);
    await waitFor(() =>
      expect(within(dialog).getByLabelText(/Filiale/)).toHaveValue(LOCATION_IDS.hamburg),
    );
  });

  it('sends once, however often it is submitted while pending', async () => {
    mockApi(handlers());
    const user = userEvent.setup();
    renderApp('/leads');
    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText(/Name/), 'Eva Braun');
    await user.type(within(dialog).getByLabelText(/Telefon/), '040 123456');
    await user.selectOptions(within(dialog).getByLabelText(/Filiale/), LOCATION_IDS.hamburg);

    const hanging = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', hanging);
    const form = dialog.querySelector('form')!;
    // Twice in the same tick, before the button can be disabled, and Enter afterwards.
    fireEvent.submit(form);
    fireEvent.submit(form);
    const button = within(dialog).getByRole('button', { name: 'Anfrage anlegen' });
    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveAttribute('aria-busy', 'true');
    await user.type(within(dialog).getByLabelText(/Name/), '{Enter}');
    fireEvent.submit(form);

    expect(hanging).toHaveBeenCalledTimes(1);
  });

  it('explains a phone number the API refuses, and can be sent again', async () => {
    const { calls } = mockApi({
      ...handlers(),
      'POST /leads': {
        status: 400,
        body: {
          error: {
            code: 'validation_error',
            message: 'Invalid request',
            details: [{ path: 'phone', message: 'Invalid phone number' }],
          },
        },
      },
    });
    const user = userEvent.setup();
    renderApp('/leads');
    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText(/Name/), 'Eva Braun');
    await user.type(within(dialog).getByLabelText(/Telefon/), '00000');
    await user.selectOptions(within(dialog).getByLabelText(/Filiale/), LOCATION_IDS.hamburg);
    const button = within(dialog).getByRole('button', { name: 'Anfrage anlegen' });
    await user.click(button);

    await waitFor(() =>
      expect(within(dialog).getByLabelText(/Telefon/)).toHaveAccessibleDescription(
        'Bitte geben Sie eine gültige Telefonnummer ein.',
      ),
    );
    expect(within(dialog).queryByRole('alert')).toBeNull();
    // Correcting the number brings back neither a banner nor the old complaint.
    await user.type(within(dialog).getByLabelText(/Telefon/), '1');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(within(dialog).getByLabelText(/Telefon/)).not.toHaveAccessibleDescription();
    await user.click(button);
    await waitFor(() => expect(posts(calls)).toHaveLength(2));
  });

  it('asks before typed input is dropped, whichever way it is closed', async () => {
    mockApi(handlers());
    const user = userEvent.setup();
    renderApp('/leads');

    const dialog = await openDialog(user);
    const note = within(dialog).getByLabelText(/Notiz/);
    await user.type(note, 'Ruft Montag an');
    const ways = [
      () => user.click(dialog.previousElementSibling!),
      () => user.keyboard('{Escape}'),
      () => user.click(within(dialog).getByRole('button', { name: 'Abbrechen' })),
    ];
    for (const close of ways) {
      await user.click(note);
      await close();
      const question = screen.getByRole('alertdialog', { name: 'Änderungen verwerfen?' });
      await user.click(within(question).getByRole('button', { name: 'Abbrechen' }));
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(note).toHaveValue('Ruft Montag an');
      // Focus is back inside, so typing, Tab and Escape go on working.
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }

    await user.keyboard('{Escape}');
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Verwerfen' }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes an untouched form without asking', async () => {
    mockApi(handlers());
    const user = userEvent.setup();
    renderApp('/leads');

    const dialog = await openDialog(user);
    await user.click(dialog.previousElementSibling!);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('shows other failures above the form', async () => {
    mockApi({ ...handlers(), 'POST /leads': fail(500, 'internal_error') });
    const user = userEvent.setup();
    renderApp('/leads');
    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText(/Name/), 'Eva Braun');
    await user.type(within(dialog).getByLabelText(/Telefon/), '040 123456');
    await user.selectOptions(within(dialog).getByLabelText(/Filiale/), LOCATION_IDS.hamburg);
    await user.click(within(dialog).getByRole('button', { name: 'Anfrage anlegen' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Etwas ist schiefgelaufen');
  });
});

describe('channel names of staff requests', () => {
  it.each([
    ['direct', 'Empfehlung'],
    ['paid', 'referral'],
  ])('in the filter chip (%s)', async (type, shown) => {
    mockApi(handlers());
    renderApp(`/leads?channel=referral&type=${type}`);
    expect(await screen.findByText(`Kanal: ${shown}`)).toBeInTheDocument();
  });
});
