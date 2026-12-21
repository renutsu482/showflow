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
