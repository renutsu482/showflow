import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderForm, type FormDeps } from './form';
import { MESSAGES } from './i18n';
import type { FormConfig, LeadRequest } from './types';

const config: FormConfig = {
  token: 'token-1',
  locale: 'de',
  company: 'Küchenstudio Weber',
  locations: [
    { id: 'l-hh', name: 'Hamburg', city: 'Hamburg' },
    { id: 'l-be', name: 'Berlin', city: 'Berlin' },
  ],
  fields: {
    preferredDate: { enabled: true, required: false },
    interest: { enabled: true, required: true },
  },
  interestOptions: ['Küche', 'Wohnzimmer'],
  timeWindows: ['morning', 'midday', 'afternoon', 'evening'],
  privacyPolicyUrl: 'https://www.kuechenstudio-weber.example/datenschutz',
  dateRange: { min: '2026-12-21', max: '2027-12-21' },
  consents: {
    privacy: { id: 'c-p', text: 'Ich bin damit einverstanden, dass Küchenstudio Weber …' },
    marketing: { id: 'c-m', text: 'Angebote per E-Mail' },
    sms: { id: 'c-s', text: 'SMS zum Termin' },
  },
};

let root: HTMLElement;

function setup(overrides: Partial<FormDeps> = {}) {
  root = document.createElement('main');
  document.body.replaceChildren(root);
  const deps: FormDeps = {
    config,
    t: MESSAGES.de,
    parentOrigin: 'https://www.kuechenstudio-weber.example',
    attribution: () => ({ utmSource: 'google', gclid: 'abc' }),
    submit: vi.fn(async () => ({ ok: true as const })),
    refreshToken: vi.fn(async () => 'token-2'),
    onSubmitted: vi.fn(),
    ...overrides,
  };
  renderForm(root, deps);
  return deps;
}

const byId = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
const setValue = (id: string, value: string) => {
  byId<HTMLInputElement | HTMLSelectElement>(id).value = value;
};
const submitForm = async () => {
  root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await vi.waitFor(() => undefined);
  await new Promise((r) => setTimeout(r, 0));
};

function fillValid() {
  setValue('locationId', 'l-be');
  setValue('interest', 'Küche');
  setValue('name', ' Anna Schmidt ');
  setValue('email', 'anna@example.com');
  setValue('phone', '040 1234567');
  byId<HTMLInputElement>('privacy').checked = true;
}

describe('widget form', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('shows field errors and does not submit an incomplete form', async () => {
    const deps = setup();
    setValue('email', 'not-an-email');
    await submitForm();
    expect(deps.submit).not.toHaveBeenCalled();
    expect(root.querySelector('[role="alert"]')!.textContent).toBe(MESSAGES.de.fixErrors);
    expect(byId('email-error').textContent).toBe(MESSAGES.de.invalidEmail);
    expect(byId('email').getAttribute('aria-invalid')).toBe('true');
    expect(byId('privacy-error').textContent).toBe(MESSAGES.de.privacyRequired);
    expect(byId('interest-error').textContent).toBe(MESSAGES.de.requiredChoice);
    expect(document.activeElement).toBe(byId('locationId'));
  });

  it('sends the request with consents, text versions and attribution', async () => {
    const deps = setup();
    fillValid();
    byId<HTMLInputElement>('sms').checked = true;
    setValue('preferredDate', '2027-01-15');
    root.querySelector<HTMLInputElement>('input[value="afternoon"]')!.checked = true;
    await submitForm();

    expect(deps.submit).toHaveBeenCalledWith({
      token: 'token-1',
      website: '',
      parentOrigin: 'https://www.kuechenstudio-weber.example',
      locale: 'de',
      locationId: 'l-be',
      preferredDate: '2027-01-15',
      timeWindow: 'afternoon',
      interest: 'Küche',
      name: 'Anna Schmidt',
      email: 'anna@example.com',
      phone: '040 1234567',
      consents: { privacy: true, marketing: false, sms: true },
      consentTextIds: { privacy: 'c-p', marketing: 'c-m', sms: 'c-s' },
      attribution: { utmSource: 'google', gclid: 'abc' },
    } satisfies LeadRequest);
    expect(root.querySelector('[role="status"] h1')!.textContent).toBe('Vielen Dank!');
    expect(deps.onSubmitted).toHaveBeenCalled();
  });

  it('links the privacy policy and hides the honeypot from assistive technology', () => {
    setup();
    const link = root.querySelector<HTMLAnchorElement>('.consent a')!;
    expect(link.href).toBe(config.privacyPolicyUrl);
    expect(link.rel).toBe('noopener noreferrer');
    const hp = root.querySelector('input[name="website"]')!;
    expect(hp.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(hp.getAttribute('tabindex')).toBe('-1');
  });

  it('marks fields the API rejected', async () => {
    setup({
      submit: vi.fn(async () => ({
        ok: false as const,
        status: 400,
        code: 'validation_error',
        fields: [{ path: 'phone' }],
      })),
    });
    fillValid();
    await submitForm();
    expect(byId('phone-error').textContent).toBe(MESSAGES.de.invalidPhone);
    expect(root.querySelector('button')!.disabled).toBe(false);
  });

  it('gets a new token when the form expired', async () => {
    const submit = vi
      .fn<FormDeps['submit']>()
      .mockResolvedValueOnce({ ok: false, status: 400, code: 'form_expired' })
      .mockResolvedValueOnce({ ok: true });
    const deps = setup({ submit });
    fillValid();
    await submitForm();
    expect(root.querySelector('[role="alert"]')!.textContent).toBe(MESSAGES.de.expired);
    expect(deps.refreshToken).toHaveBeenCalled();
    await submitForm();
    expect(submit.mock.calls[1]![0].token).toBe('token-2');
  });

  it('hides switched-off fields', () => {
    setup({
      config: {
        ...config,
        fields: {
          preferredDate: { enabled: false, required: false },
          interest: { enabled: false, required: false },
        },
      },
    });
    expect(root.querySelector('#preferredDate')).toBeNull();
    expect(root.querySelector('#interest')).toBeNull();
    expect(root.querySelector('input[name="timeWindow"]')).toBeNull();
  });
});
