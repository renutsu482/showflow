import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { i18n } from '../../i18n';
import { fail, makeMe, mockApi, ok, renderApp } from '../../test/utils';

const preview = (accountExists: boolean, locale: 'de' | 'en' = 'de') => ({
  tenantName: 'Küchenstudio Weber',
  email: 'aylin.demir@kuechenstudio-weber.example',
  role: { key: 'store_lead', name: 'Filialleitung' },
  locale,
  expiresAt: '2026-12-28T13:30:00Z',
  accountExists,
});

describe('accept invitation', () => {
  it('creates an account and signs in', async () => {
    const { calls } = mockApi({
      'GET /auth/me': fail(401, 'unauthorized'),
      'GET /invitations/token/abc': ok(preview(false)),
      'POST /invitations/token/abc/accept': { status: 201, body: makeMe('store_lead') },
    });
    const user = userEvent.setup();
    const { router } = renderApp('/invite?token=abc');

    expect(
      await screen.findByText(
        'Sie wurden eingeladen, Küchenstudio Weber als Filialleitung beizutreten.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Gültig bis 28.12.2026, 14:30.')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Ihr Name/), 'Aylin Demir');
    await user.type(screen.getByLabelText(/Passwort festlegen/), 'short');
    await user.type(screen.getByLabelText(/Passwort wiederholen/), 'short');
    await user.click(screen.getByRole('button', { name: 'Einladung annehmen' }));
    expect(screen.getByLabelText(/Passwort festlegen/)).toHaveAccessibleDescription(
      'Mindestens 10 Zeichen. Mindestens 10 Zeichen.',
    );
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.clear(screen.getByLabelText(/Passwort festlegen/));
    await user.clear(screen.getByLabelText(/Passwort wiederholen/));
    await user.type(screen.getByLabelText(/Passwort festlegen/), 'correct horse battery');
    await user.type(screen.getByLabelText(/Passwort wiederholen/), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Einladung annehmen' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/leads'));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Aylin Demir',
      password: 'correct horse battery',
    });
  });

  it('asks an existing account for its password and uses the invitation language', async () => {
    mockApi({
      'GET /auth/me': fail(401, 'unauthorized'),
      'GET /invitations/token/abc': ok(preview(true, 'en')),
      'POST /invitations/token/abc/accept': fail(401, 'invalid_credentials'),
    });
    const user = userEvent.setup();
    renderApp('/invite?token=abc');

    expect(await screen.findByLabelText(/Your current password/)).toBeInTheDocument();
    expect(i18n.language).toBe('en');
    expect(screen.queryByLabelText(/Your name/)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/Your current password/), 'wrong password');
    await user.click(screen.getByRole('button', { name: 'Accept invitation' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The password is incorrect.');
  });

  it('explains an expired invitation', async () => {
    mockApi({
      'GET /auth/me': fail(401, 'unauthorized'),
      'GET /invitations/token/old': fail(404, 'not_found'),
    });
    renderApp('/invite?token=old');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Diese Einladung ist ungültig, abgelaufen oder wurde bereits angenommen.',
    );
  });
});

describe('password reset', () => {
  it('always confirms a reset request without revealing accounts', async () => {
    const { calls } = mockApi({
      'GET /auth/me': fail(401, 'unauthorized'),
      'POST /auth/password/forgot': { status: 202, body: { status: 'accepted' } },
    });
    const user = userEvent.setup();
    renderApp('/forgot-password');
    await user.type(await screen.findByLabelText(/E-Mail/), 'someone@example.com');
    await user.click(screen.getByRole('button', { name: 'Link senden' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Falls ein Konto');
    expect(calls.at(-1)?.body).toEqual({ email: 'someone@example.com' });
  });

  it('sets a new password and handles an expired link', async () => {
    let attempts = 0;
    mockApi({
      'GET /auth/me': fail(401, 'unauthorized'),
      'POST /auth/password/reset': () =>
        ++attempts === 1 ? { status: 204 } : fail(400, 'invalid_token'),
    });
    const user = userEvent.setup();
    const first = renderApp('/reset-password?token=t1');
    await user.type(await screen.findByLabelText(/Neues Passwort/), 'correct horse battery');
    await user.type(screen.getByLabelText(/Passwort wiederholen/), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Passwort speichern' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Ihr Passwort wurde geändert.');
    first.unmount();

    renderApp('/reset-password?token=t2');
    await user.type(await screen.findByLabelText(/Neues Passwort/), 'correct horse battery');
    await user.type(screen.getByLabelText(/Passwort wiederholen/), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Passwort speichern' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Der Link ist ungültig');
    expect(screen.getByRole('link', { name: 'Neuen Link anfordern' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
  });
});
