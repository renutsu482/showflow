import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DEFAULT_ACCENT,
  DEFAULT_DESIGN,
  DEFAULT_FORM_FIELDS,
  EMPTY_FORM_TEXTS,
  type FormBody,
} from '@showflow/shared';
import { describe, expect, it, vi } from 'vitest';

import type { WidgetForm } from '../../../api/types';
import { fail, makeMe, mockApi, ok, renderApp } from '../../../test/utils';

const embed = { scriptUrl: 'https://api.showflow.example/widget.js' };
const PATH = '/settings/forms/f-website';

const FORM: WidgetForm = {
  id: 'f-website',
  publicKey: 'Ab3dEf6hIj9k',
  name: 'Website',
  active: true,
  allowedOrigins: ['https://www.kuechenstudio-weber.example'],
  privacyPolicyUrl: 'https://www.kuechenstudio-weber.example/datenschutz',
  fields: DEFAULT_FORM_FIELDS,
  texts: EMPTY_FORM_TEXTS,
  accentColor: DEFAULT_ACCENT,
  design: DEFAULT_DESIGN,
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-01T09:00:00Z',
};

async function open(me = makeMe('marketing'), wide = true) {
  vi.stubGlobal('matchMedia', () => ({
    matches: wide,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  let form: WidgetForm | null = FORM;
  let inUse = true;
  const elsewhere = (patch: Partial<WidgetForm>) => (form = { ...form!, ...patch });
  const { calls } = mockApi({
    'GET /auth/me': ok(me),
    'GET /forms': () => ok({ forms: form ? [form] : [], embed }),
    'PATCH /forms/f-website': (body) => {
      form = { ...form!, ...(body as object) };
      return ok({ form, embed });
    },
    'DELETE /forms/f-website': () => {
      if (inUse) {
        inUse = false;
        return fail(409, 'form_in_use');
      }
      form = null;
      return { status: 204 };
    },
  });
  const user = userEvent.setup();
  const view = renderApp(PATH);
  await screen.findByRole('heading', { level: 1, name: 'Website' });
  const saved = () => calls.filter((c) => c.method === 'PATCH').map((c) => c.body as FormBody);
  return { ...view, user, saved, elsewhere };
}

const canvas = () => screen.getByRole('list', { name: 'Vorschau' });
const order = () =>
  within(canvas())
    .getAllByRole('button', { name: /bearbeiten$/ })
    .map((b) => b.getAttribute('aria-label')!.replace(' bearbeiten', ''));
const pick = (name: string) => within(canvas()).getByRole('button', { name: `${name} bearbeiten` });
const settings = () => screen.getByRole('region', { name: 'Einstellungen' });

describe('form editor', () => {
  it('adds a question, edits it and saves the whole list', async () => {
    const { user, saved } = await open();
    expect(order()).toEqual(['Filiale', 'Wunschtermin', 'Interesse', 'Name', 'E-Mail', 'Telefon']);
    await user.click(screen.getByRole('button', { name: 'Auswahl' }));
    // The new field is selected and ready for its label.
    const label = within(settings()).getByLabelText(/^Bezeichnung \(Deutsch\)/);
    expect(label).toHaveFocus();
    await user.type(label, 'Stil');
    await user.type(within(settings()).getByLabelText('Option 1 (Deutsch)'), 'Modern');
    await user.click(within(settings()).getByRole('button', { name: 'Option hinzufügen' }));
    await user.type(within(settings()).getByLabelText('Option 2 (Deutsch)'), 'Landhaus');
    await user.click(within(settings()).getByRole('checkbox', { name: 'Pflichtfeld' }));
    expect(order().at(-1)).toBe('Stil');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));

    expect(await screen.findByText('Änderungen gespeichert.')).toBeInTheDocument();
    const body = saved()[0]!;
    expect(body.fields!.map((f) => f.type)).toEqual([
      ...DEFAULT_FORM_FIELDS.map((f) => f.type),
      'select',
    ]);
    expect(body.fields!.at(-1)).toMatchObject({
      label: { de: 'Stil', en: '' },
      required: true,
      options: [
        { de: 'Modern', en: '' },
        { de: 'Landhaus', en: '' },
      ],
    });
  });

  it('moves a field with the keyboard', async () => {
    const { user } = await open();
    await user.click(pick('Name'));
    const up = () => screen.getByRole('button', { name: 'Name nach oben' });
    act(() => up().focus());
    await user.keyboard('{Enter}');
    expect(order().slice(0, 4)).toEqual(['Filiale', 'Wunschtermin', 'Name', 'Interesse']);
    expect(up()).toHaveFocus();
    expect(screen.getByText('Name: Position 3 von 6')).toBeInTheDocument();
    await user.keyboard('{Enter}{Enter}');
    expect(order()[0]).toBe('Name');
    // At the top there is only one way left.
    expect(up()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Name nach unten' })).toHaveFocus();
  });

  it('locks the required fields', async () => {
    const { user } = await open();
    await user.click(pick('E-Mail'));
    expect(screen.queryByRole('button', { name: 'E-Mail löschen' })).not.toBeInTheDocument();
    const required = within(settings()).getByRole('checkbox', { name: 'Pflichtfeld' });
    expect(required).toBeChecked();
    expect(required).toBeDisabled();

    // Interest can go and come back.
    expect(screen.getByRole('button', { name: 'Interesse' })).toBeDisabled();
    await user.click(pick('Interesse'));
    await user.click(screen.getByRole('button', { name: 'Interesse löschen' }));
    expect(order()).not.toContain('Interesse');
    expect(screen.getByRole('button', { name: 'Interesse' })).toBeEnabled();
  });

  it('selects the first field with an error on save', async () => {
    const { user, saved } = await open();
    await user.click(screen.getByRole('button', { name: 'Kurztext' }));
    await user.click(pick('Name'));
    await user.click(screen.getByRole('tab', { name: 'Einbetten' }));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(screen.getByRole('tab', { name: 'Bearbeiten' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(
      within(settings()).getByText('Bitte eine deutsche Bezeichnung eingeben.'),
    ).toBeInTheDocument();
    expect(saved()).toEqual([]);
  });

  it('shows texts in both languages and refuses a color that is hard to read', async () => {
    const { user, saved } = await open();
    await user.type(within(settings()).getByLabelText('Titel (Deutsch)'), 'Beratung anfragen');
    expect(screen.getByText('Beratung anfragen')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(order()[0]).toBe('Branch');
    const color = within(settings()).getByLabelText(/^Akzentfarbe/);
    await user.clear(color);
    await user.type(color, '#FFEE00');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(within(settings()).getByText(/zu wenig Kontrast/)).toBeInTheDocument();
    expect(saved()).toEqual([]);
  });

  it('saves only what was changed here, so changes made elsewhere stay', async () => {
    const { user, saved, elsewhere } = await open();
    elsewhere({ active: false, allowedOrigins: ['https://neu.example'] });
    await user.type(within(settings()).getByLabelText('Titel (Deutsch)'), 'Beratung');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Änderungen gespeichert.')).toBeInTheDocument();
    expect(Object.keys(saved()[0]!)).toEqual(['texts']);
    // The editor now shows what the others changed.
    await user.click(screen.getByRole('tab', { name: 'Einbetten' }));
    expect(screen.getByLabelText(/^Erlaubte Domains/)).toHaveValue('https://neu.example');
    expect(screen.getByRole('checkbox', { name: /Formular ist aktiv/ })).not.toBeChecked();
  });

  it('asks before leaving with unsaved changes', async () => {
    const { user, router } = await open();
    await user.click(screen.getByRole('button', { name: 'Kurztext' }));
    await user.click(screen.getByRole('link', { name: 'Alle Formulare' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Änderungen verwerfen?' });
    expect(router.state.location.pathname).toBe(PATH);
    await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(order()).toHaveLength(7);
    await user.click(screen.getByRole('link', { name: 'Alle Formulare' }));
    await user.click(await screen.findByRole('button', { name: 'Verwerfen' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings/forms'));
  });

  it('shows the embed code and checks the domains', async () => {
    const { user, saved } = await open();
    await user.click(screen.getByRole('tab', { name: 'Einbetten' }));
    expect(
      screen.getByText(`<script src="${embed.scriptUrl}" data-form="Ab3dEf6hIj9k" async></script>`),
    ).toBeInTheDocument();
    expect(screen.getByText(/speichert standardmäßig nichts/)).toBeInTheDocument();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'));
    await user.click(screen.getByRole('button', { name: 'Code kopieren' }));
    expect(await screen.findByText(/Kopieren nicht möglich/)).toBeInTheDocument();

    const domains = screen.getByLabelText(/^Erlaubte Domains/);
    await user.clear(domains);
    expect(domains).toHaveAccessibleDescription(/auf keiner Website angezeigt/);
    await user.type(domains, 'kein domain');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(screen.getByText('„kein domain“ ist keine gültige Domain.')).toBeInTheDocument();
    expect(saved()).toEqual([]);
  });

  it('deletes a form after a confirmation and explains when it cannot', async () => {
    const { user, router } = await open();
    await user.click(screen.getByRole('tab', { name: 'Einbetten' }));
    await user.click(screen.getByRole('button', { name: 'Formular löschen' }));
    const confirm = screen.getByRole('alertdialog', { name: 'Website löschen?' });
    await user.click(within(confirm).getByRole('button', { name: 'Löschen' }));
    expect(await within(confirm).findByText(/nur deaktivieren/)).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Löschen' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings/forms'));
  });

  it('uses a menu and a drawer on small screens', async () => {
    const { user } = await open(makeMe('marketing'), false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Feld hinzufügen' }));
    await user.click(screen.getByRole('menuitem', { name: 'Zahl' }));
    const drawer = screen.getByRole('dialog', { name: 'Einstellungen' });
    const label = within(drawer).getByLabelText(/^Bezeichnung \(Deutsch\)/);
    expect(label).toHaveFocus();
    await user.type(label, 'Budget');
    await user.click(within(drawer).getByRole('button', { name: 'Schließen' }));
    expect(order().at(-1)).toBe('Budget');
  });

  it('is read-only for roles that may only view forms', async () => {
    const me = makeMe('manager');
    me.role = { ...me.role!, permissions: { ...me.role!.permissions, forms: 'view' } };
    const { user } = await open(me);
    expect(screen.getByText('Sie haben hier nur Leserechte.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Speichern' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Kurztext' })).not.toBeInTheDocument();
    await user.click(pick('Name'));
    expect(within(settings()).getByLabelText(/^Bezeichnung \(Deutsch\)/)).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Name nach oben' })).not.toBeInTheDocument();
  });
});
