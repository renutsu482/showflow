import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DEFAULT_ACCENT,
  DEFAULT_DESIGN,
  DEFAULT_FORM_FIELDS,
  DEFAULT_MAIL,
  DEFAULT_THANKS,
  EMPTY_FORM_TEXTS,
  WIDGET_MESSAGE,
  type FormBody,
} from '@showflow/shared';
import { describe, expect, it, vi } from 'vitest';

import type { PreviewData, WidgetForm } from '../../../api/types';
import { fail, makeMe, mockApi, ok, renderApp } from '../../../test/utils';
import { THEMES } from './themes';

const embed = { scriptUrl: 'https://api.showflow.example/widget.js' };
const PATH = '/settings/forms/f-website';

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

const PREVIEW_DATA: PreviewData = {
  locale: 'de',
  company: 'Küchenstudio Weber',
  locations: [{ id: 'l-hamburg', name: 'Hamburg', city: 'Hamburg' }],
  timeWindows: ['morning'],
  dateRange: { min: '2026-12-21', max: '2027-12-21' },
  consents: {
    privacy: { id: 'c-p', text: 'Datenschutz' },
    marketing: { id: 'c-m', text: 'Angebote' },
    sms: { id: 'c-s', text: 'SMS' },
  },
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
    'GET /forms/preview-data': ok(PREVIEW_DATA),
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
  it('shows a field only for certain answers', async () => {
    const { user, saved } = await open();
    await user.click(pick('Telefon'));
    expect(within(settings()).queryByLabelText('Anzeigen')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Kurztext' }));
    await user.type(within(settings()).getByLabelText(/^Bezeichnung \(Deutsch\)/), 'Maße');
    await user.selectOptions(
      within(settings()).getByLabelText('Anzeigen'),
      'Je nach Antwort auf „Interesse“',
    );
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(
      within(settings()).getByText('Bitte mindestens eine Antwort auswählen.'),
    ).toBeInTheDocument();
    const option = DEFAULT_FORM_FIELDS.find((f) => f.type === 'interest')!.options[0]!.de;
    await user.click(within(settings()).getByRole('checkbox', { name: option }));
    expect(within(canvas()).getByText(`Nur bei „Interesse“: ${option}`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Änderungen gespeichert.')).toBeInTheDocument();
    expect(saved()[0]!.fields.at(-1)!.showIf).toEqual({ fieldId: 'interest', values: [option] });
  });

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
    expect(screen.getByRole('tab', { name: 'Felder' })).toHaveAttribute('aria-selected', 'true');
    expect(
      within(settings()).getByText('Bitte eine deutsche Bezeichnung eingeben.'),
    ).toBeInTheDocument();
    expect(saved()).toEqual([]);
  });

  it('gives a field a width and a placeholder', async () => {
    const { user, saved } = await open();
    await user.click(pick('Name'));
    await user.selectOptions(within(settings()).getByLabelText(/^Breite/), 'half');
    await user.type(
      within(settings()).getByLabelText('Platzhalter (Deutsch)'),
      'Vor- und Nachname',
    );
    expect(pick('Name').closest('li')).toHaveClass('cardHalf');
    expect(within(canvas()).getByText('Vor- und Nachname')).toBeInTheDocument();
    // A date shows the browser's own hint.
    await user.click(pick('Wunschtermin'));
    expect(within(settings()).queryByLabelText('Platzhalter (Deutsch)')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await screen.findByText('Änderungen gespeichert.');
    expect(saved()[0]!.fields!.find((f) => f.id === 'name')).toMatchObject({
      width: 'half',
      placeholder: { de: 'Vor- und Nachname', en: '' },
    });
  });

  it('adds a hidden field and explains parameters that are captured anyway', async () => {
    const { user, saved } = await open();
    await user.click(screen.getByRole('button', { name: 'Verstecktes Feld' }));
    await user.type(within(settings()).getByLabelText(/^Bezeichnung \(Deutsch\)/), 'Kampagne');
    const param = within(settings()).getByLabelText(/^URL-Parameter/);
    await user.type(param, 'utm_source');
    expect(within(settings()).getByText(/automatisch erfasst/)).toBeInTheDocument();
    await user.clear(param);
    await user.type(param, 'a&b');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(param).toBeInvalid();
    expect(saved()).toEqual([]);
    await user.clear(param);
    await user.type(param, 'campaign_id');
    expect(within(settings()).queryByText(/automatisch erfasst/)).not.toBeInTheDocument();
    await user.type(within(settings()).getByLabelText(/^Standardwert/), 'web');
    expect(within(settings()).queryByLabelText(/^Breite/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await screen.findByText('Änderungen gespeichert.');
    expect(saved()[0]!.fields!.at(-1)).toMatchObject({
      type: 'hidden',
      label: { de: 'Kampagne', en: '' },
      param: 'campaign_id',
      defaultValue: 'web',
    });
  });

  it('takes changes back and does them again', async () => {
    const { user } = await open();
    const undoButton = screen.getByRole('button', { name: 'Rückgängig' });
    const redoButton = screen.getByRole('button', { name: 'Wiederholen' });
    expect(undoButton).toBeDisabled();
    await user.click(pick('Interesse'));
    await user.click(screen.getByRole('button', { name: 'Interesse löschen' }));
    await user.click(undoButton);
    expect(order()).toContain('Interesse');
    expect(screen.queryByText('Nicht gespeichert')).not.toBeInTheDocument();
    await user.click(redoButton);
    expect(order()).not.toContain('Interesse');

    // Saving keeps the history: the form then differs from the saved one.
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await screen.findByText('Änderungen gespeichert.');
    act(() => (document.activeElement as HTMLElement).blur());
    await user.keyboard('{Control>}z{/Control}');
    expect(order()).toContain('Interesse');
    expect(screen.getByText('Nicht gespeichert')).toBeInTheDocument();

    // Inside a text field the browser's own undo applies.
    await user.click(within(settings()).getByLabelText('Titel (Deutsch)'));
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(order()).toContain('Interesse');
  });

  it('styles the form with a theme and single settings', async () => {
    const { user, saved } = await open();
    await user.click(screen.getByRole('tab', { name: 'Design' }));
    await user.click(screen.getByRole('button', { name: 'Dunkel' }));
    const dark = THEMES.find((theme) => theme.id === 'dark')!;
    expect(screen.getByLabelText(/^Hintergrund/)).toHaveValue(dark.design.background);
    fireEvent.change(screen.getByRole('slider', { name: 'Breite des Formulars' }), {
      target: { value: '800' },
    });
    await user.selectOptions(screen.getByLabelText(/^Beschriftung/), 'left');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await screen.findByText('Änderungen gespeichert.');
    expect(saved()[0]).toEqual({
      accentColor: dark.accentColor,
      design: { ...dark.design, width: 800, labels: 'left' },
    });
    await user.click(screen.getByRole('button', { name: 'Zurücksetzen' }));
    expect(screen.getByLabelText(/^Hintergrund/)).toHaveValue('#FFFFFF');
  });

  it('opens the design tab when a color cannot be read', async () => {
    const { user, saved } = await open();
    await user.click(screen.getByRole('tab', { name: 'Design' }));
    const text = screen.getByLabelText(/^Text/);
    await user.clear(text);
    await user.type(text, '#AAAAAA');
    await user.click(screen.getByRole('tab', { name: 'Felder' }));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(screen.getByRole('tab', { name: 'Design' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByText(/Text ist auf dieser Farbe schwer lesbar/)).toHaveLength(2);
    expect(saved()).toEqual([]);
  });

  it('edits the thank-you page and shows it with an invented request', async () => {
    const { user, saved } = await open();
    await user.click(screen.getByRole('tab', { name: 'Danke-Seite' }));
    const frame = await screen.findByTitle<HTMLIFrameElement>('Vorschau des Formulars');
    const post = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => undefined);
    const origin = new URL(frame.src).origin;
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: WIDGET_MESSAGE.ready },
          origin,
          source: frame.contentWindow,
        }),
      );
    });

    const responseTime = 'innerhalb von 24 Stunden';
    await user.type(within(settings()).getByLabelText('Antwortzeit (Deutsch)'), responseTime);
    await user.click(within(settings()).getByRole('checkbox', { name: /^Zusammenfassung/ }));
    const thanks = {
      responseTime: { de: responseTime, en: '' },
      showSummary: true,
      redirectUrl: '',
    };
    expect(post).toHaveBeenLastCalledWith(
      {
        type: WIDGET_MESSAGE.preview,
        config: expect.objectContaining({ thanks }),
        sent: expect.objectContaining({ locationId: 'l-hamburg', interest: 'Küche' }),
      },
      origin,
    );

    // An address without https is reported on its own tab.
    const url = () => within(settings()).getByLabelText(/^Weiterleitung/);
    await user.type(url(), 'http://weber.example');
    await user.click(screen.getByRole('tab', { name: 'Felder' }));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(url()).toBeInvalid();
    expect(saved()).toEqual([]);
    await user.clear(url());
    await user.type(url(), ' https://weber.example/danke ');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await screen.findByText('Änderungen gespeichert.');
    expect(saved()).toEqual([
      { thanks: { ...thanks, redirectUrl: 'https://weber.example/danke' } },
    ]);
  });

  it('previews the unsaved form in the real widget', async () => {
    const { user } = await open();
    await user.type(within(settings()).getByLabelText('Titel (Deutsch)'), 'Beratung');
    await user.click(screen.getByRole('button', { name: 'Vorschau' }));
    const dialog = screen.getByRole('dialog', { name: 'Vorschau' });
    const frame = await within(dialog).findByTitle<HTMLIFrameElement>('Vorschau des Formulars');
    const url = new URL(frame.src);
    expect(url.origin + url.pathname).toBe('https://api.showflow.example/widget/preview/form');
    expect(url.searchParams.get('origin')).toBe(location.origin);

    const post = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => undefined);
    const receive = (data: object, origin = url.origin) =>
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', { data, origin, source: frame.contentWindow }),
        );
      });
    receive({ type: WIDGET_MESSAGE.ready }, 'https://evil.example');
    expect(post).not.toHaveBeenCalled();
    receive({ type: WIDGET_MESSAGE.ready });
    expect(post).toHaveBeenCalledWith(
      {
        type: WIDGET_MESSAGE.preview,
        config: expect.objectContaining({
          company: 'Küchenstudio Weber',
          texts: { ...EMPTY_FORM_TEXTS, title: { de: 'Beratung', en: '' } },
        }),
      },
      url.origin,
    );
    receive({ type: WIDGET_MESSAGE.resize, height: 812.4 });
    expect(frame.style.height).toBe('813px');

    expect(frame.style.maxWidth).toBe('640px');
    await user.click(within(dialog).getByRole('button', { name: 'Handy' }));
    expect(frame.style.maxWidth).toBe('375px');
    await user.click(within(dialog).getByRole('button', { name: 'English' }));
    const english = await within(dialog).findByTitle<HTMLIFrameElement>('Vorschau des Formulars');
    expect(new URL(english.src).searchParams.get('lang')).toBe('en');
  });

  it('shows texts in both languages and refuses a color that is hard to read', async () => {
    const { user, saved } = await open();
    await user.type(within(settings()).getByLabelText('Titel (Deutsch)'), 'Beratung anfragen');
    expect(screen.getByText('Beratung anfragen')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(order()[0]).toBe('Branch');
    await user.click(screen.getByRole('tab', { name: 'Design' }));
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
