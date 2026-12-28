import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { fail, makeMe, mockApi, ok, renderApp } from '../test/utils';

const TOKEN = 'a'.repeat(43);
const SUMMARY = {
  tenantName: 'Küchenstudio Weber',
  locationName: 'Hamburg',
  receivedAt: '2026-12-21T09:15:00Z',
  acknowledged: null,
};

describe('acknowledge page', () => {
  it('shows the request without customer data and acknowledges on click', async () => {
    const { calls } = mockApi({
      'POST /ack/lookup': ok(SUMMARY),
      'POST /ack': ok({
        ...SUMMARY,
        acknowledged: { at: '2026-12-21T09:20:00Z', by: 'Lars Petersen' },
      }),
    });
    const user = userEvent.setup();
    renderApp(`/ack?token=${TOKEN}`);

    expect(await screen.findByText('Hamburg')).toBeInTheDocument();
    expect(screen.getByText('21.12.2026, 10:15')).toBeInTheDocument();
    // Opening the link alone does not acknowledge.
    expect(calls.filter((c) => c.path === '/ack')).toHaveLength(0);
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/ack/lookup', body: { token: TOKEN } });

    await user.click(screen.getByRole('button', { name: 'Anfrage bestätigen' }));
    expect(
      await screen.findByText('Bestätigt von Lars Petersen am 21.12.2026, 10:20.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Anfrage bestätigen' })).not.toBeInTheDocument();
  });

  it('explains expired and invalid links', async () => {
    mockApi({ 'POST /ack/lookup': fail(410, 'expired') });
    const first = renderApp(`/ack?token=${TOKEN}`);
    expect(await screen.findByText('Dieser Link ist abgelaufen.')).toBeInTheDocument();
    first.unmount();

    renderApp('/ack');
    expect(await screen.findByText(/Dieser Link ist ungültig/)).toBeInTheDocument();
  });
});

describe('customer appointment page', () => {
  const LINK = {
    tenantName: 'Küchenstudio Weber',
    locationName: 'Hamburg',
    address: 'Musterstraße 1, 20095 Hamburg',
    timezone: 'Europe/Berlin',
    country: 'DE',
    startsAt: '2099-01-15T13:00:00Z',
    endsAt: '2099-01-15T14:00:00Z',
    cancelled: false,
    wish: null,
    locale: 'de',
  };

  it('cancels only after a second click', async () => {
    const { calls } = mockApi({
      'POST /appointment-link/lookup': ok(LINK),
      'POST /appointment-link/cancel': ok({ ...LINK, cancelled: true }),
    });
    const user = userEvent.setup();
    renderApp(`/termin?token=${TOKEN}`);

    expect(await screen.findByText(/15\.01\.2099, 14:00–15:00/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Termin absagen' }));
    expect(calls.some((c) => c.path === '/appointment-link/cancel')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Ja, Termin absagen' }));
    expect(await screen.findByText('Der Termin ist abgesagt.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Termin/ })).not.toBeInTheDocument();
  });

  it('shows days and times like the country of the branch', async () => {
    const link = { ...LINK, timezone: 'America/New_York', country: 'US' };
    mockApi({ 'POST /appointment-link/lookup': ok(link) });
    renderApp(`/termin?token=${TOKEN}`);
    expect(await screen.findByText(/01\/15\/2099, 8:00 AM–9:00 AM/)).toBeInTheDocument();
  });

  it('asks for another time', async () => {
    const { calls } = mockApi({
      'POST /appointment-link/lookup': ok(LINK),
      'POST /appointment-link/reschedule': ok({
        ...LINK,
        wish: { day: '2099-02-01', timeWindow: 'morning' },
      }),
    });
    const user = userEvent.setup();
    renderApp(`/termin?token=${TOKEN}`);
    await user.click(await screen.findByRole('button', { name: 'Anderen Termin anfragen' }));
    await user.click(screen.getByRole('button', { name: 'Anfrage senden' }));
    expect(screen.getByLabelText(/^Wunschtag/)).toHaveAccessibleDescription('Pflichtfeld.');

    await user.type(screen.getByLabelText(/^Wunschtag/), '2099-02-01');
    await user.selectOptions(screen.getByLabelText('Tageszeit'), 'morning');
    await user.click(screen.getByRole('button', { name: 'Anfrage senden' }));
    expect(await screen.findByText(/01\.02\.2099, Vormittag/)).toBeInTheDocument();
    expect(calls.at(-1)?.body).toEqual({
      token: TOKEN,
      startsAt: LINK.startsAt,
      day: '2099-02-01',
      timeWindow: 'morning',
      message: null,
    });
  });

  it('explains links of past appointments', async () => {
    mockApi({ 'POST /appointment-link/lookup': fail(410, 'expired') });
    renderApp(`/termin?token=${TOKEN}`);
    expect(await screen.findByText(/Dieser Termin ist vorbei/)).toBeInTheDocument();
  });
});

describe('profile', () => {
  it('saves the mobile number and shows server validation errors', async () => {
    let attempt = 0;
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('store_lead')),
      'PATCH /auth/me': () => {
        attempt += 1;
        return attempt === 1
          ? fail(400, 'validation_error')
          : ok({
              ...makeMe('store_lead'),
              user: { ...makeMe('store_lead').user, phone: '+491701234567' },
            });
      },
    });
    const user = userEvent.setup();
    renderApp('/');

    await user.click(await screen.findByRole('button', { name: /Benutzermenü/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Profil' }));
    const dialog = screen.getByRole('dialog', { name: 'Profil' });
    const phone = within(dialog).getByLabelText(/^Mobilnummer/);
    await user.type(phone, '123');
    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    expect(await within(dialog).findByText(/gültige Mobilnummer/)).toBeInTheDocument();

    await user.clear(phone);
    await user.type(phone, '0170 1234567');
    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toEqual({
      name: 'Jonas Weber',
      phone: '0170 1234567',
    });
  });
});
