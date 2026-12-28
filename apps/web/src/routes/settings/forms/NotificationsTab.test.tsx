import {
  DEFAULT_ACCENT,
  DEFAULT_DESIGN,
  DEFAULT_FORM_FIELDS,
  DEFAULT_MAIL,
  DEFAULT_THANKS,
  EMPTY_FORM_TEXTS,
} from '@showflow/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { FormNotifications, WidgetForm } from '../../../api/types';
import { fail, LOCATIONS, makeMe, MEMBERS, mockApi, ok, renderApp } from '../../../test/utils';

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

const NOTIFICATIONS: FormNotifications = {
  branches: [
    {
      id: 'l-berlin',
      name: 'Berlin',
      first: ['Jonas Weber'],
      sms: false,
      escalationMinutes: 20,
      then: [],
    },
    {
      id: 'l-hamburg',
      name: 'Hamburg',
      first: ['Lars Petersen'],
      sms: true,
      escalationMinutes: 15,
      then: ['Tom Krause', 'Jonas Weber'],
    },
  ],
  recipients: ['m-tom'],
  eligible: [
    { membershipId: 'm-eva', name: 'Eva Lang', allBranches: false },
    { membershipId: 'm-tom', name: 'Tom Krause', allBranches: true },
  ],
};

async function open(me = makeMe('owner'), refuse = false) {
  let form = FORM;
  let state = NOTIFICATIONS;
  const { calls } = mockApi({
    'GET /auth/me': ok(me),
    'GET /forms': () => ok({ forms: [form], embed }),
    'GET /locations': ok({ locations: LOCATIONS }),
    'GET /members': ok({ members: MEMBERS }),
    'GET /members/options': ok({ members: MEMBERS }),
    'GET /forms/f-website/notifications': () => ok(state),
    'PATCH /forms/f-website': (body) => {
      form = { ...form, ...(body as object) };
      return ok({ form, embed });
    },
    'PUT /forms/f-website/recipients': (body) => {
      if (refuse) {
        refuse = false;
        state = { ...state, recipients: [], eligible: state.eligible.slice(0, 1) };
        return fail(400, 'invalid_recipient');
      }
      state = { ...state, recipients: (body as { membershipIds: string[] }).membershipIds };
      return ok(state);
    },
  });
  const user = userEvent.setup();
  renderApp('/settings/forms/f-website');
  await user.click(await screen.findByRole('tab', { name: 'Benachrichtigungen' }));
  await screen.findByRole('checkbox', { name: /Eva Lang/ });
  const sent = (method: string) => calls.filter((c) => c.method === method).map((c) => c.body);
  return { user, sent };
}

const save = () => screen.getByRole('button', { name: 'Speichern' });
const eva = () => screen.getByRole('checkbox', { name: /Eva Lang/ });
const tom = () => screen.getByRole('checkbox', { name: /Tom Krause/ });

describe('notifications tab', () => {
  it('shows who is told first and after how many minutes it escalates', async () => {
    const { user } = await open();
    const [berlin, hamburg] = within(
      screen.getByRole('region', { name: 'Wer benachrichtigt wird' }),
    ).getAllByRole('listitem');
    expect(hamburg).toHaveTextContent('Sofort per E-Mail und SMS: Lars Petersen');
    expect(hamburg).toHaveTextContent(
      'Ohne Bestätigung nach 15 Minuten: Tom Krause und Jonas Weber',
    );
    // Without a branch lead everyone is told at once.
    expect(berlin).toHaveTextContent('Sofort per E-Mail: Jonas Weber');
    expect(berlin).toHaveTextContent('Keine Filialleitung hinterlegt');
    expect(berlin).not.toHaveTextContent('20 Minuten');

    await user.click(within(hamburg!).getByRole('link', { name: 'Filiale Hamburg öffnen' }));
    const drawer = await screen.findByRole('dialog', { name: 'Hamburg' });
    await user.click(within(drawer).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('saves recipients and email texts with the form', async () => {
    const { user, sent } = await open();
    expect(tom()).toBeChecked();
    await user.click(eva());
    expect(screen.getByText('Nicht gespeichert')).toBeInTheDocument();
    // Taken back: nothing to save.
    await user.click(eva());
    expect(screen.queryByText('Nicht gespeichert')).not.toBeInTheDocument();

    await user.click(eva());
    await user.click(screen.getByLabelText('Betreff (Deutsch)'));
    await user.paste('Danke,\t{name}');
    await user.click(save());
    expect(await screen.findByText('Änderungen gespeichert.')).toBeInTheDocument();
    expect(sent('PATCH')).toEqual([
      { mail: { ...DEFAULT_MAIL, subject: { de: 'Danke, {name}', en: '' } } },
    ]);
    expect(sent('PUT')).toEqual([{ membershipIds: ['m-eva', 'm-tom'] }]);

    // Undo works across a save; without other changes only the recipients are sent.
    await user.click(screen.getByRole('button', { name: 'Rückgängig' }));
    await user.click(screen.getByRole('button', { name: 'Rückgängig' }));
    expect(eva()).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Wiederholen' }));
    expect(eva()).toBeChecked();
    await user.click(tom());
    await user.click(save());
    await waitFor(() => expect(sent('PUT')).toHaveLength(2));
    expect(sent('PUT')[1]).toEqual({ membershipIds: ['m-eva'] });
  });

  it('explains it when a recipient lost access and saves the rest', async () => {
    const { user, sent } = await open(makeMe('owner'), true);
    await user.click(eva());
    await user.click(save());
    expect(await screen.findByText(/darf keine Anfragen mehr sehen/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Tom Krause')).not.toBeInTheDocument());
    await user.click(save());
    expect(await screen.findByText('Änderungen gespeichert.')).toBeInTheDocument();
    expect(sent('PUT').at(-1)).toEqual({ membershipIds: ['m-eva'] });
  });

  it('is read-only without the right to edit forms', async () => {
    const owner = makeMe('owner');
    const { permissions } = owner.role!;
    await open({
      ...owner,
      role: { ...owner.role!, permissions: { ...permissions, forms: 'view', settings: 'none' } },
    });
    expect(eva()).toBeDisabled();
    expect(screen.getByLabelText('Betreff (Deutsch)')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Speichern' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Hamburg/ })).not.toBeInTheDocument();
  });
});
