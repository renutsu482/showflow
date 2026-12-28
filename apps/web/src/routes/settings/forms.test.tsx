import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DEFAULT_ACCENT,
  DEFAULT_DESIGN,
  DEFAULT_MAIL,
  DEFAULT_THANKS,
  DEFAULT_FORM_FIELDS,
  EMPTY_FORM_TEXTS,
} from '@showflow/shared';
import { describe, expect, it } from 'vitest';

import type { WidgetForm } from '../../api/types';
import { makeMe, mockApi, ok, renderApp } from '../../test/utils';

const embed = { scriptUrl: 'https://api.showflow.example/widget.js' };

const FORM: WidgetForm = {
  id: 'f-website',
  publicKey: 'Ab3dEf6hIj9k',
  custom: false,
  name: 'Website',
  active: true,
  allowedOrigins: ['https://www.kuechenstudio-weber.example'],
  privacyPolicyUrl: 'https://www.kuechenstudio-weber.example/datenschutz',
  fields: DEFAULT_FORM_FIELDS,
  texts: EMPTY_FORM_TEXTS,
  accentColor: DEFAULT_ACCENT,
  design: DEFAULT_DESIGN,
  thanks: DEFAULT_THANKS,
  mail: DEFAULT_MAIL,
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-01T09:00:00Z',
};

describe('forms', () => {
  it('lists forms, warns about one without a domain and opens the editor', async () => {
    mockApi({
      'GET /auth/me': ok(makeMe('marketing')),
      'GET /forms': ok({
        forms: [FORM, { ...FORM, id: 'f-2', name: 'Landingpage', allowedOrigins: [] }],
        embed,
      }),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/settings/forms');

    const row = await screen.findByRole('row', { name: /Website/ });
    expect(row).toHaveTextContent('www.kuechenstudio-weber.example');
    expect(row).toHaveTextContent('Aktiv');
    expect(screen.getByRole('row', { name: /Landingpage/ })).toHaveTextContent(
      'Formular wird nirgends angezeigt',
    );
    await user.click(row);
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings/forms/f-website'));
  });

  it('copies a form and opens the copy', async () => {
    let forms: WidgetForm[] = [FORM];
    mockApi({
      'GET /auth/me': ok(makeMe('marketing')),
      'GET /forms': () => ok({ forms, embed }),
      'POST /forms/f-website/copy': () => {
        const form = { ...FORM, id: 'f-copy', name: 'Website (Kopie)', active: false };
        forms = [...forms, form];
        return { status: 201, body: { form, embed } };
      },
    });
    const user = userEvent.setup();
    const { router } = renderApp('/settings/forms');
    await user.click(await screen.findByRole('button', { name: 'Website kopieren' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Website (Kopie)' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/settings/forms/f-copy');
  });

  it('creates a form from name and privacy policy and opens it', async () => {
    let forms: WidgetForm[] = [];
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /forms': () => ok({ forms, embed }),
      'POST /forms': (body) => {
        const form = { ...FORM, ...(body as object), id: 'f-new' };
        forms = [form];
        return { status: 201, body: { form, embed } };
      },
    });
    const user = userEvent.setup();
    const { router } = renderApp('/settings/forms');

    await user.click((await screen.findAllByRole('button', { name: 'Formular anlegen' }))[0]!);
    const dialog = screen.getByRole('dialog', { name: 'Neues Formular' });
    await user.type(within(dialog).getByLabelText(/^Name/), 'Landingpage');
    await user.type(within(dialog).getByLabelText(/^Datenschutzerklärung/), 'datenschutz');
    await user.click(within(dialog).getByRole('button', { name: 'Formular anlegen' }));
    expect(within(dialog).getByText(/vollständige Adresse/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    const url = within(dialog).getByLabelText(/^Datenschutzerklärung/);
    await user.clear(url);
    await user.type(url, FORM.privacyPolicyUrl);
    await user.click(within(dialog).getByRole('button', { name: 'Formular anlegen' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings/forms/f-new'));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Landingpage',
      active: true,
      allowedOrigins: [],
      privacyPolicyUrl: FORM.privacyPolicyUrl,
      fields: DEFAULT_FORM_FIELDS,
      texts: EMPTY_FORM_TEXTS,
      accentColor: DEFAULT_ACCENT,
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Landingpage' })).toBeVisible();
  });
});
