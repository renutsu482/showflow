import {
  CUSTOM_MESSAGE,
  DEFAULT_DESIGN,
  DEFAULT_THANKS,
  WIDGET_MESSAGE,
  type FormField,
} from '@showflow/shared/constants';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import type { FormConfig } from './types';

const text = () => ({ de: '', en: '' });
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
const config: FormConfig = {
  token: '',
  locale: 'de',
  company: 'Küchenstudio Weber',
  locations: [{ id: 'l-hh', name: 'Hamburg', city: 'Hamburg' }],
  fields: (['locationId', 'name', 'email', 'phone'] as const).map(field),
  texts: { title: text(), intro: text(), button: text(), thanksTitle: text(), thanksText: text() },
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
};

const CLOSES = '<button onclick="showflow.close()">x</button>';
const PAGE = 'https://app.showflow.example';
const receive = (data: object) =>
  window.dispatchEvent(new MessageEvent('message', { data, origin: PAGE, source: window.parent }));
const show = (overrides: Partial<FormConfig>) =>
  receive({ type: WIDGET_MESSAGE.preview, config: { ...config, ...overrides } });
const fromCode = (type: string) =>
  window.dispatchEvent(
    new MessageEvent('message', {
      data: { type },
      origin: 'null',
      source: document.querySelector('iframe')!.contentWindow,
    }),
  );
const closeButton = () => document.querySelector<HTMLButtonElement>('.popup-close')!;

describe('form page in a popup', () => {
  const post = vi.fn();

  beforeAll(async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
      },
    );
    // The page around the form.
    vi.stubGlobal('parent', { postMessage: post });
    document.body.innerHTML = '<main id="app"></main>';
    history.replaceState(
      null,
      '',
      `/widget/preview/form?origin=${encodeURIComponent(PAGE)}&lang=de&mode=popup`,
    );
    await import('./index');
  });

  it('can be closed as long as the code has not taken over', () => {
    expect(closeButton().hidden).toBe(false);
    show({ code: CLOSES });
    expect(closeButton().hidden).toBe(false);
    fromCode(CUSTOM_MESSAGE.loaded);
    expect(closeButton().hidden).toBe(true);
    fromCode(CUSTOM_MESSAGE.failed);
    expect(closeButton().hidden).toBe(false);
  });

  it('stays closable when the code breaks while it starts', () => {
    show({ code: CLOSES });
    fromCode(CUSTOM_MESSAGE.failed);
    fromCode(CUSTOM_MESSAGE.loaded);
    expect(closeButton().hidden).toBe(false);
  });

  it('stays closable when the code has no way out', () => {
    show({ code: '<p>' });
    fromCode(CUSTOM_MESSAGE.loaded);
    expect(closeButton().hidden).toBe(false);
  });

  it('passes on that the popup opened and that the code closes it', () => {
    show({ code: '<p>' });
    const inner = vi
      .spyOn(document.querySelector('iframe')!.contentWindow!, 'postMessage')
      .mockReturnValue(undefined);
    receive({ type: WIDGET_MESSAGE.opened });
    expect(inner).not.toHaveBeenCalled();
    fromCode(CUSTOM_MESSAGE.loaded);
    expect(inner).toHaveBeenCalledWith({ type: CUSTOM_MESSAGE.opened }, '*');
    post.mockClear();
    fromCode(CUSTOM_MESSAGE.close);
    expect(post).toHaveBeenCalledWith({ type: WIDGET_MESSAGE.close }, PAGE);
  });

  it('shows errors with a way out', () => {
    show({ code: '<p>' });
    fromCode(CUSTOM_MESSAGE.loaded);
    show({ code: '<p>', locations: [] });
    expect(document.querySelector('[role=alert]')).not.toBeNull();
    expect(document.getElementById('app')!.className).toBe('');
    expect(closeButton().hidden).toBe(false);
  });

  it('puts a standard form on a panel that can be closed', () => {
    show({});
    expect(document.body.classList.contains('popup')).toBe(true);
    expect(document.getElementById('app')!.style.maxWidth).toBe(`${DEFAULT_DESIGN.width}px`);
    expect(closeButton().hidden).toBe(false);
    post.mockClear();
    closeButton().click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(post.mock.calls.map(([m]) => m)).toEqual([
      { type: WIDGET_MESSAGE.close },
      { type: WIDGET_MESSAGE.close },
    ]);
  });
});
