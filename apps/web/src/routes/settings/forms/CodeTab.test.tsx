import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  codeIssues,
  DEFAULT_ACCENT,
  DEFAULT_DESIGN,
  DEFAULT_FORM_FIELDS,
  DEFAULT_MAIL,
  DEFAULT_THANKS,
  EMPTY_FORM_TEXTS,
  MAX_CODE_BYTES,
  WIDGET_MESSAGE,
  type FormField,
} from '@showflow/shared';
import { describe, expect, it, vi } from 'vitest';

import type { PreviewData, WidgetForm } from '../../../api/types';
import { fail, makeMe, mockApi, ok, renderApp } from '../../../test/utils';
import example from './exampleForm.html?raw';

const embed = { scriptUrl: 'https://api.showflow.example/widget.js' };
const COMPLETE = '<div data-showflow-consents></div><script>showflow.submit({})</script>';
const QUESTION: FormField = {
  id: 'f_style',
  type: 'text',
  label: { de: 'Stil', en: '' },
  help: { de: '', en: '' },
  required: false,
  options: [],
  width: 'full',
  placeholder: { de: '', en: '' },
};

const FORM: WidgetForm = {
  id: 'f-popup',
  publicKey: 'Ab3dEf6hIj9k',
  name: 'Popup',
  active: false,
  custom: true,
  allowedOrigins: ['https://www.kuechenstudio-weber.example'],
  privacyPolicyUrl: 'https://www.kuechenstudio-weber.example/datenschutz',
  fields: [...DEFAULT_FORM_FIELDS, QUESTION],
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
  timeWindows: [],
  dateRange: { min: '2026-12-21', max: '2027-12-21' },
  consents: {
    privacy: { id: 'c-p', text: 'Datenschutz' },
    marketing: { id: 'c-m', text: 'Angebote' },
    sms: { id: 'c-s', text: 'SMS' },
  },
};

async function open({
  me = makeMe('owner'),
  code = '',
  active = false,
  refuse = '',
  upload = Promise.resolve(),
} = {}) {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  let form = { ...FORM, active };
  const { calls } = mockApi({
    'GET /auth/me': ok(me),
    'GET /forms': () => ok({ forms: [form], embed }),
    'GET /forms/preview-data': ok(PREVIEW_DATA),
    'GET /forms/f-popup/code': ok({ code }),
    'PUT /forms/f-popup/code': async (body) => {
      await upload;
      return refuse === 'code' ? fail(409, 'code_incomplete') : ok(body as object);
    },
    'PATCH /forms/f-popup': (body) => {
      if (refuse === 'form') return fail(409, 'code_incomplete');
      form = { ...form, ...(body as object) };
      return ok({ form, embed });
    },
  });
  const user = userEvent.setup();
  renderApp('/settings/forms/f-popup');
  await screen.findByRole('heading', { level: 1, name: 'Popup' });
  const writes = () =>
    calls.filter((c) => c.method !== 'GET').map((c) => [`${c.method} ${c.path}`, c.body]);
  return { user, calls, writes };
}

const area = () => screen.findByLabelText<HTMLTextAreaElement>(/^HTML, CSS und JavaScript/);
const type = async (code: string) => fireEvent.change(await area(), { target: { value: code } });
const save = () => screen.getByRole('button', { name: 'Speichern' });
const check = (text: RegExp) =>
  screen.getAllByRole('listitem').find((item) => text.test(item.textContent!));

describe('custom form', () => {
  it('has a complete example without anything from other servers', () => {
    expect(codeIssues(example)).toEqual([]);
    expect(example).not.toMatch(/https?:\/\//);
  });

  it('shows what is still missing while the code is typed', async () => {
    const { user } = await open();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Code',
      'Felder',
      'Benachrichtigungen',
      'Verknüpfungen',
      'Einbetten',
    ]);
    await area();
    expect(check(/sendet Anfragen/)).toHaveTextContent(/fehlt/);
    await type('<script>showflow.submit({})</script>');
    expect(check(/sendet Anfragen/)).toHaveTextContent(/erledigt/);
    expect(check(/Einwilligungen/)).toHaveTextContent(/fehlt/);

    // Own code is only replaced after a question.
    await user.click(screen.getByRole('button', { name: 'Beispiel einfügen' }));
    const dialog = screen.getByRole('alertdialog');
    expect(await area()).toHaveValue('<script>showflow.submit({})</script>');
    await user.click(within(dialog).getByRole('button', { name: 'Ersetzen' }));
    expect((await area()).value).toBe(example.replace(/\r\n/g, '\n'));
    expect(check(/Einwilligungen/)).toHaveTextContent(/erledigt/);
  });

  it('previews the code after a pause and notices a sample request', async () => {
    await open({ code: '<p>Alt</p>' });
    const frame = await screen.findByTitle<HTMLIFrameElement>('Vorschau des Formulars');
    const post = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => undefined);
    const receive = (message: string) =>
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            data: { type: message },
            origin: new URL(frame.src).origin,
            source: frame.contentWindow,
          }),
        );
      });
    const shown = () =>
      post.mock.calls.map(([m]) => (m as unknown as { config: { code: string } }).config.code);
    receive(WIDGET_MESSAGE.ready);
    expect(shown()).toEqual(['<p>Alt</p>']);
    // The code decides how wide it is.
    expect(frame.style.maxWidth).toBe('');

    await type('<p>N');
    await type('<p>Neu</p>');
    await waitFor(() => expect(shown()).toEqual(['<p>Alt</p>', '<p>Neu</p>']), { timeout: 2000 });

    expect(check(/Beispielanfrage/)).toHaveTextContent(/fehlt/);
    receive(WIDGET_MESSAGE.submitted);
    expect(check(/Beispielanfrage/)).toHaveTextContent(/erledigt/);
    // Changed code has to prove it again.
    await type('<p>Neuer</p>');
    expect(check(/Beispielanfrage/)).toHaveTextContent(/fehlt/);
  });

  it('saves the code before the form is switched on', async () => {
    const { user, writes } = await open();
    await type(COMPLETE);
    await user.click(screen.getByRole('tab', { name: 'Einbetten' }));
    await user.click(screen.getByRole('checkbox', { name: /Formular ist aktiv/ }));
    await user.click(save());
    expect(await screen.findByText('Änderungen gespeichert.')).toBeInTheDocument();
    expect(writes()).toEqual([
      ['PUT /forms/f-popup/code', { code: COMPLETE }],
      ['PATCH /forms/f-popup', { active: true }],
    ]);
    await user.click(screen.getByRole('tab', { name: 'Code' }));
    expect(await area()).toHaveValue(COMPLETE);
  });

  it('keeps what is typed while the code is being saved', async () => {
    let finish = () => {};
    const upload = new Promise<void>((resolve) => (finish = resolve));
    const { user } = await open({ upload });
    await type(COMPLETE);
    await user.click(save());
    await user.click(screen.getByRole('tab', { name: 'Einbetten' }));
    await user.click(screen.getByRole('checkbox', { name: /Formular ist aktiv/ }));
    await act(async () => finish());
    await waitFor(() => expect(save()).toBeEnabled());
    expect(screen.getByRole('checkbox', { name: /Formular ist aktiv/ })).toBeChecked();
  });

  it('switches the form off before it saves code that is not complete', async () => {
    const { user, writes } = await open({ code: COMPLETE, active: true });
    await type('<p>Umbau</p>');
    await user.click(screen.getByRole('tab', { name: 'Einbetten' }));
    await user.click(screen.getByRole('checkbox', { name: /Formular ist aktiv/ }));
    await user.click(save());
    expect(await screen.findByText('Änderungen gespeichert.')).toBeInTheDocument();
    expect(writes()).toEqual([
      ['PATCH /forms/f-popup', { active: false }],
      ['PUT /forms/f-popup/code', { code: '<p>Umbau</p>' }],
    ]);
  });

  it('says at the switch why the form cannot be active', async () => {
    const { user } = await open({ refuse: 'form' });
    await area();
    await user.click(screen.getByRole('tab', { name: 'Einbetten' }));
    await user.click(screen.getByRole('checkbox', { name: /Formular ist aktiv/ }));
    await user.click(save());
    const reason = await screen.findByText(/erst aktiv sein, wenn der Code/);
    expect(
      screen.getByRole('checkbox', { name: /Formular ist aktiv/ }),
    ).toHaveAccessibleDescription(reason.textContent!);
    expect(screen.getByText('Nicht gespeichert')).toBeInTheDocument();
  });

  it('keeps typed code when an active form refuses it, and code that is too long', async () => {
    const { user, writes } = await open({ code: COMPLETE, active: true, refuse: 'code' });
    await type('<p>Kaputt</p>');
    await user.click(save());
    expect(await screen.findByText(/erst aktiv sein, wenn der Code/)).toBeInTheDocument();
    expect(await area()).toHaveValue('<p>Kaputt</p>');

    await type('ä'.repeat(MAX_CODE_BYTES / 2 + 1));
    await user.click(screen.getByRole('tab', { name: 'Einbetten' }));
    await user.click(save());
    expect(await area()).toBeInvalid();
    expect(writes()).toHaveLength(1);
  });

  it('does not load the code for roles that may not see it', async () => {
    const { user, calls } = await open({ me: makeMe('marketing') });
    expect(await screen.findByText(/Den Code können nur Rollen/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Vorschau' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.path.endsWith('/code'))).toBe(false);
    // Everything else about the form stays editable.
    await user.click(screen.getByRole('tab', { name: 'Einbetten' }));
    expect(screen.getByLabelText(/^Erlaubte Domains/)).toBeEnabled();
  });

  it('shows the id of own questions and leaves out what only the standard form draws', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('tab', { name: 'Felder' }));
    const settings = screen.getByRole('region', { name: 'Einstellungen' });
    expect(within(settings).getByText(/Texte stehen im Code/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Stil bearbeiten' }));
    expect(within(settings).getByText('f_style')).toBeInTheDocument();
    expect(within(settings).queryByLabelText(/^Breite/)).not.toBeInTheDocument();
    await user.click(within(settings).getByRole('button', { name: 'ID kopieren' }));
    expect(await navigator.clipboard.readText()).toBe('f_style');
  });

  it('has one snippet for the page and one for a popup', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('tab', { name: 'Einbetten' }));
    expect(screen.getByText(/data-form="Ab3dEf6hIj9k"/)).toBeInTheDocument();
    expect(screen.getByText(/data-showflow-open="Ab3dEf6hIj9k"/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Popup-Code kopieren' }));
    expect(await navigator.clipboard.readText()).toContain('data-showflow-open="Ab3dEf6hIj9k"');
  });
});

describe('creating a custom form', () => {
  async function dialog(role: 'owner' | 'marketing') {
    let forms: WidgetForm[] = [];
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe(role)),
      'GET /forms': () => ok({ forms, embed }),
      'GET /forms/preview-data': ok(PREVIEW_DATA),
      'GET /forms/f-popup/code': ok({ code: '' }),
      'POST /forms': (body) => {
        forms = [{ ...FORM, ...(body as object) }];
        return { status: 201, body: { form: forms[0], embed } };
      },
    });
    const user = userEvent.setup();
    const { router } = renderApp('/settings/forms');
    await user.click((await screen.findAllByRole('button', { name: 'Formular anlegen' }))[0]!);
    const view = within(screen.getByRole('dialog', { name: 'Neues Formular' }));
    return { user, view, calls, router };
  }

  it('is one of two kinds', async () => {
    const { user, view, calls, router } = await dialog('owner');
    await user.selectOptions(view.getByLabelText(/^Art/), 'Custom Form (eigener Code)');
    await user.type(view.getByLabelText(/^Name/), 'Popup');
    await user.type(view.getByLabelText(/^Datenschutzerklärung/), FORM.privacyPolicyUrl);
    await user.click(view.getByRole('button', { name: 'Formular anlegen' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings/forms/f-popup'));
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      name: 'Popup',
      custom: true,
      active: false,
    });
    expect(await area()).toHaveValue('');
  });

  it('is not offered without the right to manage code', async () => {
    const { view } = await dialog('marketing');
    expect(view.queryByLabelText(/^Art/)).not.toBeInTheDocument();
  });
});
