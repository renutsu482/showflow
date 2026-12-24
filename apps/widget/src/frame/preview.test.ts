import {
  DEFAULT_DESIGN,
  DEFAULT_THANKS,
  WIDGET_MESSAGE,
  type FormField,
  type FormTexts,
} from '@showflow/shared/constants';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { MESSAGES } from './i18n';
import type { FormConfig } from './types';

const text = (de = '') => ({ de, en: '' });
const field = (type: FormField['type']): FormField => ({
  id: type,
  type,
  label: text(),
  help: text(),
  required: true,
  options: [],
  width: 'full',
  placeholder: text(),
});
const config = (title: string): FormConfig => ({
  token: '',
  locale: 'de',
  company: 'Küchenstudio Weber',
  locations: [{ id: 'l-hh', name: 'Hamburg', city: 'Hamburg' }],
  fields: (['locationId', 'name', 'email', 'phone'] as const).map(field),
  texts: Object.fromEntries(
    ['title', 'intro', 'button', 'thanksTitle', 'thanksText'].map((key) => [
      key,
      text(key === 'title' ? title : ''),
    ]),
  ) as unknown as FormTexts,
  accentColor: '#1E5A47',
  design: DEFAULT_DESIGN,
  thanks: DEFAULT_THANKS,
  timeWindows: [],
  privacyPolicyUrl: 'https://www.kuechenstudio-weber.example/datenschutz',
  dateRange: { min: '2026-12-21', max: '2027-12-21' },
  consents: {
    privacy: { id: 'c-p', text: 'Datenschutz' },
    marketing: { id: 'c-m', text: 'Angebote' },
    sms: { id: 'c-s', text: 'SMS' },
  },
});

const EDITOR = 'https://app.showflow.example';
const receive = (title: string, origin = EDITOR) =>
  window.dispatchEvent(
    new MessageEvent('message', {
      data: { type: WIDGET_MESSAGE.preview, config: config(title) },
      origin,
      source: window.parent,
    }),
  );
const title = () => document.querySelector('h1')?.textContent;

describe('form preview', () => {
  const fetchMock = vi.fn();

  beforeAll(async () => {
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
      },
    );
    document.body.innerHTML = '<main id="app"></main>';
    history.replaceState(
      null,
      '',
      `/widget/preview/form?origin=${encodeURIComponent(EDITOR)}&lang=de`,
    );
    await import('./index');
  });

  it('shows the form the editor sends, and nothing from anyone else', () => {
    receive('Fremd', 'https://evil.example');
    expect(title()).toBeUndefined();
    receive('Entwurf');
    expect(title()).toBe('Entwurf');
    receive('Entwurf 2');
    expect(title()).toBe('Entwurf 2');
  });

  it('shows the thank-you page alone while it is edited', () => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: WIDGET_MESSAGE.preview,
          config: config('Entwurf'),
          sent: { locationId: 'l-hh', name: 'Anna Schmidt', answers: {} },
        },
        origin: EDITOR,
        source: window.parent,
      }),
    );
    expect(title()).toBe(MESSAGES.de.successTitle);
    receive('Entwurf 2');
    expect(title()).toBe('Entwurf 2');
  });

  it('checks the input like the real form, but sends nothing', async () => {
    const form = document.querySelector('form')!;
    const submit = () => form.dispatchEvent(new Event('submit', { cancelable: true }));
    submit();
    expect(document.querySelector('[role="alert"]')!.textContent).toBe(MESSAGES.de.fixErrors);

    const fill = { name: 'Anna Schmidt', email: 'anna@example.com', phone: '040 1234567' };
    for (const [id, value] of Object.entries(fill)) {
      document.querySelector<HTMLInputElement>(`#${id}`)!.value = value;
    }
    document.querySelector<HTMLInputElement>('#privacy')!.checked = true;
    submit();
    await vi.waitFor(() => expect(title()).toBe(MESSAGES.de.successTitle));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
