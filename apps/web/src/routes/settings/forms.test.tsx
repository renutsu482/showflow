import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { WidgetForm } from '../../api/types';
import { fail, makeMe, mockApi, ok, renderApp } from '../../test/utils';

const SCRIPT_URL = 'https://api.showflow.example/widget.js';

const FORM: WidgetForm = {
  id: 'f-website',
  publicKey: 'Ab3dEf6hIj9k',
  name: 'Website',
  active: true,
  allowedOrigins: ['https://www.kuechenstudio-weber.example'],
  privacyPolicyUrl: 'https://www.kuechenstudio-weber.example/datenschutz',
  fields: {
    preferredDate: { enabled: true, required: false },
    interest: { enabled: true, required: false },
  },
  interestOptions: ['Küche', 'Wohnzimmer'],
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-01T09:00:00Z',
};

describe('forms', () => {
  it('lists forms and shows the embed code with the storage notice', async () => {
    mockApi({
      'GET /auth/me': ok(makeMe('marketing')),
      'GET /forms': ok({ forms: [FORM], embed: { scriptUrl: SCRIPT_URL } }),
    });
    const user = userEvent.setup();
    renderApp('/settings/forms');

    const row = await screen.findByRole('row', { name: /Website/ });
    expect(row).toHaveTextContent('www.kuechenstudio-weber.example');
    expect(row).toHaveTextContent('Aktiv');
    await user.click(row);

    const drawer = screen.getByRole('dialog', { name: 'Website' });
    expect(
      within(drawer).getByText(
        `<script src="${SCRIPT_URL}" data-form="Ab3dEf6hIj9k" async></script>`,
      ),
    ).toBeInTheDocument();
    expect(within(drawer).getByText(/speichert standardmäßig nichts/)).toBeInTheDocument();
    expect(within(drawer).getByText(/ShowflowWidget.grantConsent\(\)/)).toBeInTheDocument();

    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'));
    await user.click(within(drawer).getByRole('button', { name: 'Code kopieren' }));
    expect(await within(drawer).findByText(/Kopieren nicht möglich/)).toBeInTheDocument();
  });

  it('validates domains and creates a form with normalised lists', async () => {
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /forms': ok({ forms: [], embed: { scriptUrl: SCRIPT_URL } }),
      'POST /forms': (body) => ({
        status: 201,
        body: {
          form: { ...FORM, ...(body as object), id: 'f-new' },
          embed: { scriptUrl: SCRIPT_URL },
        },
      }),
    });
    const user = userEvent.setup();
    renderApp('/settings/forms');

    await user.click((await screen.findAllByRole('button', { name: 'Formular anlegen' }))[0]!);
    const drawer = screen.getByRole('dialog', { name: 'Neues Formular' });
    await user.type(within(drawer).getByLabelText(/^Name/), 'Landingpage');
    await user.type(within(drawer).getByLabelText(/^Erlaubte Domains/), 'kein domain{Enter}');
    await user.type(
      within(drawer).getByLabelText(/^Datenschutzerklärung/),
      'https://www.kuechenstudio-weber.example/datenschutz',
    );
    await user.click(within(drawer).getByRole('button', { name: 'Speichern' }));
    expect(within(drawer).getByText('„kein domain“ ist keine gültige Domain.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    const domains = within(drawer).getByLabelText(/^Erlaubte Domains/);
    await user.clear(domains);
    await user.type(domains, 'www.kuechenstudio-weber.example{Enter}{Enter}localhost:5174');
    // Hiding a field also clears its required flag.
    await user.click(within(drawer).getByRole('checkbox', { name: 'Interesse' }));
    await user.click(within(drawer).getByRole('button', { name: 'Speichern' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Landingpage',
      active: true,
      allowedOrigins: ['www.kuechenstudio-weber.example', 'localhost:5174'],
      privacyPolicyUrl: 'https://www.kuechenstudio-weber.example/datenschutz',
      fields: {
        preferredDate: { enabled: true, required: false },
        interest: { enabled: false, required: false },
      },
      interestOptions: ['Küche', 'Wohnzimmer', 'Esszimmer', 'Schlafzimmer', 'Sonstiges'],
    });
    // After creating, the drawer shows the new form with its embed code.
    expect(await screen.findByRole('dialog', { name: 'Landingpage' })).toBeInTheDocument();
  });

  it('warns about a form without a domain, wants interest options and asks before it drops changes', async () => {
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /forms': ok({
        forms: [{ ...FORM, allowedOrigins: [] }],
        embed: { scriptUrl: SCRIPT_URL },
      }),
    });
    const user = userEvent.setup();
    renderApp('/settings/forms');

    const row = await screen.findByRole('row', { name: /Website/ });
    expect(row).toHaveTextContent('Formular wird nirgends angezeigt');
    await user.click(row);
    const drawer = screen.getByRole('dialog', { name: 'Website' });
    expect(within(drawer).getByLabelText(/^Erlaubte Domains/)).toHaveAccessibleDescription(
      /auf keiner Website angezeigt/,
    );

    await user.clear(within(drawer).getByLabelText(/^Auswahl für/));
    await user.click(within(drawer).getByRole('button', { name: 'Speichern' }));
    expect(within(drawer).getByText(/Bitte 1 bis 20 Optionen/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);

    await user.click(within(drawer).getByRole('button', { name: 'Abbrechen' }));
    const discard = screen.getByRole('alertdialog', { name: 'Änderungen verwerfen?' });
    await user.click(within(discard).getByRole('button', { name: 'Verwerfen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('deletes a form after a confirmation and explains when it cannot', async () => {
    let inUse = true;
    mockApi({
      'GET /auth/me': ok(makeMe('marketing')),
      'GET /forms': ok({ forms: [FORM], embed: { scriptUrl: SCRIPT_URL } }),
      'DELETE /forms/f-website': () => (inUse ? fail(409, 'form_in_use') : { status: 204 }),
    });
    const user = userEvent.setup();
    renderApp('/settings/forms');

    await user.click(await screen.findByRole('row', { name: /Website/ }));
    await user.click(screen.getByRole('button', { name: 'Löschen' }));
    const confirm = screen.getByRole('alertdialog', { name: 'Website löschen?' });
    await user.click(within(confirm).getByRole('button', { name: 'Löschen' }));
    expect(await within(confirm).findByText(/nur deaktivieren/)).toBeInTheDocument();
    inUse = false;
    await user.click(within(confirm).getByRole('button', { name: 'Löschen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('is read-only for roles that may only view forms', async () => {
    const me = makeMe('manager');
    me.role = { ...me.role!, permissions: { ...me.role!.permissions, forms: 'view' } };
    mockApi({
      'GET /auth/me': ok(me),
      'GET /forms': ok({ forms: [FORM], embed: { scriptUrl: SCRIPT_URL } }),
    });
    const user = userEvent.setup();
    renderApp('/settings/forms');
    expect(screen.queryByRole('button', { name: 'Formular anlegen' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('row', { name: /Website/ }));
    const drawer = screen.getByRole('dialog', { name: 'Website' });
    expect(within(drawer).getByLabelText(/^Name/)).toBeDisabled();
    expect(within(drawer).queryByRole('button', { name: 'Speichern' })).not.toBeInTheDocument();
  });
});
