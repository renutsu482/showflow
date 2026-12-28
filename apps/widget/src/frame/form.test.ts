import { DEFAULT_DESIGN, DEFAULT_THANKS, type FormField } from '@showflow/shared/constants';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderForm, type FormDeps } from './form';
import { MESSAGES } from './i18n';
import type { FormConfig, LeadRequest } from './types';

const text = (de = '', en = '') => ({ de, en });
const field = (
  id: string,
  type: FormField['type'],
  overrides: Partial<FormField> = {},
): FormField => ({
  id,
  type,
  label: text(),
  help: text(),
  required: false,
  options: [],
  width: 'full',
  placeholder: text(),
  ...overrides,
});
const builtIn = (type: FormField['type'], overrides: Partial<FormField> = {}) =>
  field(type, type, { required: true, ...overrides });

const config: FormConfig = {
  token: 'token-1',
  locale: 'de',
  company: 'Küchenstudio Weber',
  locations: [
    { id: 'l-hh', name: 'Hamburg', city: 'Hamburg' },
    { id: 'l-be', name: 'Berlin', city: 'Berlin' },
  ],
  fields: [
    builtIn('locationId'),
    builtIn('preferredDate', { required: false }),
    builtIn('interest', { options: [text('Küche', 'Kitchen'), text('Wohnzimmer')] }),
    builtIn('name'),
    builtIn('email', { width: 'half' }),
    builtIn('phone', { width: 'half' }),
  ],
  texts: { title: text(), intro: text(), button: text(), thanksTitle: text(), thanksText: text() },
  accentColor: '#1E5A47',
  design: DEFAULT_DESIGN,
  thanks: DEFAULT_THANKS,
  timeWindows: ['morning', 'midday', 'afternoon', 'evening'],
  privacyPolicyUrl: 'https://www.kuechenstudio-weber.example/datenschutz',
  dateRange: { min: '2026-12-21', max: '2027-12-21' },
  consents: {
    privacy: { id: 'c-p', text: 'Ich bin damit einverstanden, dass Küchenstudio Weber …' },
    marketing: { id: 'c-m', text: 'Angebote per E-Mail' },
    sms: { id: 'c-s', text: 'SMS zum Termin' },
  },
};

const abroad: FormConfig = {
  ...config,
  locations: [
    {
      ...config.locations[0]!,
      country: 'DE',
      dateRange: { min: '2026-12-22', max: '2027-12-22' },
    },
    {
      ...config.locations[1]!,
      country: 'US',
      dateRange: { min: '2026-12-21', max: '2027-12-21' },
    },
  ],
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
    params: () => ({}),
    submit: vi.fn(async () => ({ ok: true as const })),
    refreshToken: vi.fn(async () => 'token-2'),
    onSubmitted: vi.fn(),
    reload: vi.fn(async () => undefined),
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
  beforeEach(() => {
    vi.restoreAllMocks();
    // jsdom has no layout and no scrolling.
    Element.prototype.scrollIntoView = vi.fn();
  });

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
      answers: {},
      hidden: {},
      consents: { privacy: true, marketing: false, sms: true },
      consentTextIds: { privacy: 'c-p', marketing: 'c-m', sms: 'c-s' },
      attribution: { utmSource: 'google', gclid: 'abc' },
    } satisfies LeadRequest);
    expect(root.querySelector('[role="status"] h1')!.textContent).toBe('Vielen Dank!');
    expect(deps.onSubmitted).toHaveBeenCalled();
  });

  it('sends hidden values without showing the fields', async () => {
    const hidden = (id: string, param: string) =>
      field(id, 'hidden', { label: text('Kampagne'), param, defaultValue: 'web' });
    const deps = setup({
      config: {
        ...config,
        fields: [
          ...config.fields,
          hidden('f_hidd00001', 'campaign_id'),
          hidden('f_hidd00002', 'constructor'),
        ],
        thanks: { ...DEFAULT_THANKS, showSummary: true },
      },
      params: () => ({ campaign_id: '42', other: 'x' }),
    });
    expect(root.textContent).not.toContain('Kampagne');
    fillValid();
    await submitForm();
    expect(vi.mocked(deps.submit).mock.calls[0]![0].hidden).toEqual({ f_hidd00001: '42' });
    expect(root.querySelector('dl')).not.toBeNull();
    expect(root.textContent).not.toContain('Kampagne');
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
    expect(deps.refreshToken).toHaveBeenCalledWith('token-1');
    await submitForm();
    expect(submit.mock.calls[1]![0].token).toBe('token-2');
  });

  it('scrolls to a message that belongs to no field', async () => {
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    setup({ submit: vi.fn(async () => ({ ok: false as const, status: 500 })) });
    await submitForm();
    // The first field with an error has the focus and must stay in view.
    expect(scroll).not.toHaveBeenCalled();
    fillValid();
    await submitForm();
    expect(scroll.mock.contexts).toEqual([root.querySelector('[role="alert"]')]);
  });

  it('hides switched-off fields', () => {
    setup({
      config: {
        ...config,
        fields: config.fields.filter((f) => f.id !== 'preferredDate' && f.id !== 'interest'),
      },
    });
    expect(root.querySelector('#preferredDate')).toBeNull();
    expect(root.querySelector('#interest')).toBeNull();
    expect(root.querySelector('input[name="timeWindow"]')).toBeNull();
  });

  const OPTIONS = [text('Matt', 'Matte'), text('Holz')];
  const QUESTIONS = [
    field('f_text00001', 'text', { label: text('Wohnort'), help: text('Nur der Ort') }),
    field('f_area00001', 'textarea', { label: text('Wünsche') }),
    field('f_numb00001', 'number', { label: text('Budget'), required: true }),
    field('f_date00001', 'date', { label: text('Umzug') }),
    field('f_sele00001', 'select', { label: text('Stil'), options: OPTIONS }),
    field('f_mult00001', 'multiselect', { label: text('Fronten', 'Fronts'), options: OPTIONS }),
    field('f_chec00001', 'checkbox', { label: text('Altküche abholen') }),
  ];
  const withQuestions = { ...config, fields: [...config.fields, ...QUESTIONS] };

  it('renders the default form in the same order as before', () => {
    setup();
    const ids = [...root.querySelectorAll('.form [id][name]:not([type="checkbox"])')].map(
      (node) => node.id,
    );
    expect(ids).toEqual(['locationId', 'preferredDate', 'interest', 'name', 'email', 'phone']);
    expect(byId('email').closest('.w-half')).not.toBeNull();
    expect(byId('phone').closest('.w-half')).not.toBeNull();
    expect(byId('name').closest('.w-full')).not.toBeNull();
    expect(root.querySelector('h1')!.textContent).toBe(MESSAGES.de.title);
  });

  it('renders every question type with label, help and required marker', async () => {
    const deps = setup({ config: withQuestions });
    const label = (id: string) => root.querySelector(`label[for="${id}"]`)!.textContent;
    expect(label('f_text00001')).toBe('Wohnort (optional)');
    expect(label('f_numb00001')).toBe('Budget');
    expect(byId('f_text00001').getAttribute('aria-describedby')).toContain('f_text00001-help');
    expect(byId('f_text00001-help').textContent).toBe('Nur der Ort');
    expect(byId('f_area00001').tagName).toBe('TEXTAREA');
    expect(byId('f_date00001').getAttribute('type')).toBe('date');
    expect(root.querySelectorAll('input[name="f_mult00001"]')).toHaveLength(2);

    fillValid();
    await submitForm();
    expect(deps.submit).not.toHaveBeenCalled();
    expect(byId('f_numb00001-error').textContent).toBe(MESSAGES.de.required);
  });

  it('sends answers by field id with their types', async () => {
    const deps = setup({ config: withQuestions });
    fillValid();
    setValue('f_text00001', ' Kiel ');
    setValue('f_numb00001', '15000.5');
    setValue('f_sele00001', 'Holz');
    for (const box of root.querySelectorAll<HTMLInputElement>('input[name="f_mult00001"]')) {
      box.checked = true;
    }
    await submitForm();
    expect(vi.mocked(deps.submit).mock.calls[0]![0].answers).toEqual({
      f_text00001: 'Kiel',
      f_numb00001: 15000.5,
      f_sele00001: 'Holz',
      f_mult00001: ['Matt', 'Holz'],
      f_chec00001: false,
    });
  });

  it('falls back to German, then to the standard text', async () => {
    setup({
      t: MESSAGES.en,
      config: {
        ...withQuestions,
        locale: 'en',
        texts: {
          ...config.texts,
          title: text('Beratung', 'Consultation'),
          button: text('Absenden'),
          thanksTitle: text('Danke!', 'Thanks!'),
        },
      },
    });
    expect(root.querySelector('h1')!.textContent).toBe('Consultation');
    expect(root.querySelector('button')!.textContent).toBe('Absenden');
    expect(root.querySelector('.intro')!.textContent).toContain('Küchenstudio Weber will contact');
    expect(root.querySelector('label[for="name"]')!.textContent).toBe('Name');
    // The option shows in English and is sent as the German value.
    const option = byId<HTMLSelectElement>('f_sele00001').options[1]!;
    expect([option.text, option.value]).toEqual(['Matte', 'Matt']);

    fillValid();
    setValue('f_numb00001', '1');
    await submitForm();
    expect(root.querySelector('[role="status"] h1')!.textContent).toBe('Thanks!');
  });

  it('never parses labels as HTML', () => {
    const html = '<img src=x>';
    setup({
      config: {
        ...config,
        fields: [
          ...config.fields,
          field('f_head00001', 'heading', { label: text(html) }),
          field('f_para00001', 'paragraph', { label: text(html) }),
          field('f_text00001', 'text', { label: text(html), help: text(html) }),
        ],
      },
    });
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('h2')!.textContent).toBe(html);
  });

  it.each(['answers.f_new000001', 'answers.f_sele00001', 'interest', 'preferredDate'])(
    'offers to load a form that was changed meanwhile (%s)',
    async (path) => {
      const deps = setup({
        config: {
          ...withQuestions,
          fields: withQuestions.fields.filter((f) => f.id !== 'preferredDate'),
        },
        submit: vi.fn(async () => ({
          ok: false as const,
          status: 400,
          code: 'validation_error',
          fields: [{ path }],
        })),
      });
      fillValid();
      setValue('f_numb00001', '1');
      await submitForm();
      const alert = root.querySelector('[role="alert"]')!;
      expect(alert.textContent).toContain(MESSAGES.de.formChanged);
      alert.querySelector('button')!.click();
      expect(deps.reload).toHaveBeenCalled();
    },
  );

  it('keeps what was typed when the changed form is loaded', async () => {
    const reload = vi.fn(async (_typed: FormData) => undefined);
    setup({
      config: withQuestions,
      reload,
      submit: vi.fn(async () => ({
        ok: false as const,
        status: 400,
        code: 'validation_error',
        fields: [{ path: 'fields.preferredDate' }],
      })),
    });
    fillValid();
    setValue('f_numb00001', '15000');
    setValue('f_sele00001', 'Holz');
    root.querySelector<HTMLInputElement>('input[name="f_mult00001"][value="Matt"]')!.checked = true;
    root.querySelector<HTMLInputElement>('input[name="timeWindow"][value="midday"]')!.checked =
      true;
    byId<HTMLInputElement>('f_chec00001').checked = true;
    byId<HTMLInputElement>('privacy').checked = true;
    await submitForm();
    root.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    const typed = reload.mock.calls[0]![0];

    // "Holz" is no longer offered and one question is gone.
    setup({
      typed,
      config: {
        ...withQuestions,
        fields: withQuestions.fields
          .filter((f) => f.id !== 'f_numb00001')
          .map((f) => (f.id === 'f_sele00001' ? { ...f, options: [text('Matt')] } : f)),
      },
    });
    const value = (id: string) => byId<HTMLInputElement>(id).value;
    expect(['locationId', 'interest', 'email', 'f_sele00001'].map(value)).toEqual([
      'l-be',
      'Küche',
      'anna@example.com',
      '',
    ]);
    const checked = [...root.querySelectorAll<HTMLInputElement>('input:checked')].map(
      (i) => `${i.name}=${i.value}`,
    );
    // Consent is given anew: its text may have changed too.
    expect(checked).toEqual(['timeWindow=midday', 'f_mult00001=Matt', 'f_chec00001=on']);
  });

  it('keeps the form when the changed one cannot be loaded', async () => {
    setup({
      reload: vi.fn(async () => Promise.reject(new Error('offline'))),
      submit: vi.fn(async () => ({
        ok: false as const,
        status: 400,
        code: 'validation_error',
        fields: [{ path: 'interest' }],
      })),
    });
    fillValid();
    await submitForm();
    root.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    await vi.waitFor(() =>
      expect(root.querySelector('[role="alert"]')!.textContent).toBe(MESSAGES.de.failed),
    );
    expect(byId<HTMLInputElement>('email').value).toBe('anna@example.com');
  });

  describe('conditions', () => {
    const fields = [
      ...config.fields.filter((f) => f.type !== 'preferredDate'),
      field('f_style0001', 'select', { options: [text('Modern'), text('Landhaus')] }),
      field('f_budget001', 'text', {
        required: true,
        showIf: { fieldId: 'f_style0001', values: ['Modern'] },
      }),
      builtIn('preferredDate', { showIf: { fieldId: 'f_style0001', values: ['Modern'] } }),
    ];
    const choose = (value: string) => {
      setValue('f_style0001', value);
      byId('f_style0001').dispatchEvent(new Event('change', { bubbles: true }));
    };
    const visible = () => !byId('f_budget001').closest<HTMLElement>('.field')!.hidden;

    it('shows a field only after the right answer and keeps what was typed', async () => {
      const deps = setup({ config: { ...config, fields } });
      fillValid();
      expect(visible()).toBe(false);
      choose('Modern');
      expect(visible()).toBe(true);
      await submitForm();
      // Shown: now they are required.
      expect(byId('f_budget001-error').textContent).toBe(MESSAGES.de.required);
      expect(byId('preferredDate-error').textContent).toBe(MESSAGES.de.required);
      setValue('f_budget001', '15000');
      setValue('preferredDate', '2027-01-15');
      choose('Landhaus');
      expect(visible()).toBe(false);
      choose('Modern');
      expect(byId<HTMLInputElement>('f_budget001').value).toBe('15000');

      choose('Landhaus');
      await submitForm();
      expect(vi.mocked(deps.submit).mock.calls[0]![0]).toMatchObject({
        answers: { f_style0001: 'Landhaus' },
        preferredDate: null,
      });
      expect(vi.mocked(deps.submit).mock.calls[0]![0].answers).not.toHaveProperty('f_budget001');
    });

    it.each(['preferredDate', 'timeWindow'])(
      'offers the changed form when the API asks for a field that is not shown (%s)',
      async (path) => {
        setup({
          config: { ...config, fields },
          submit: vi.fn(async () => ({
            ok: false as const,
            status: 400,
            code: 'validation_error',
            fields: [{ path }],
          })),
        });
        fillValid();
        choose('Landhaus');
        await submitForm();
        const alert = root.querySelector('[role="alert"]')!;
        expect(alert.textContent).toContain(MESSAGES.de.formChanged);
        expect(alert.querySelector('button')).not.toBeNull();
      },
    );

    it('starts with the fields for restored input', () => {
      const typed = new FormData();
      typed.set('f_style0001', 'Modern');
      typed.set('f_budget001', '15000');
      setup({ config: { ...config, fields }, typed });
      expect(visible()).toBe(true);
    });
  });

  it('gives every field its share of the row', () => {
    setup({
      config: {
        ...config,
        fields: [
          builtIn('locationId'),
          builtIn('preferredDate', { width: 'half' }),
          field('f_floor0001', 'multiselect', { width: 'third', options: [text('EG')] }),
          field('f_hint00001', 'paragraph', { width: 'half', label: text('Hinweis') }),
        ],
      },
    });
    const cells = [...root.querySelector('.fields')!.children].map((c) =>
      [...c.classList].find((name) => name.startsWith('w-')),
    );
    expect(cells).toEqual(['w-full', 'w-half', 'w-third', 'w-half']);
  });

  it('shows placeholders in the form language, German when there is none', () => {
    const fields = [
      builtIn('name', { placeholder: text('Vor- und Nachname', 'Full name') }),
      field('f_budget001', 'number', { placeholder: text('z. B. 15000') }),
    ];
    setup({ config: { ...config, locale: 'en', fields } });
    expect(byId<HTMLInputElement>('name').placeholder).toBe('Full name');
    expect(byId<HTMLInputElement>('f_budget001').placeholder).toBe('z. B. 15000');
  });

  it('sets the accent color', () => {
    setup({ config: { ...config, accentColor: '#0B4F7C' } });
    const style = document.documentElement.style;
    expect(style.getPropertyValue('--color-accent')).toBe('#0B4F7C');
    expect(style.getPropertyValue('--color-accent-tint')).toMatch(/^#/);
    document.documentElement.removeAttribute('style');
  });

  it('follows the chosen branch with date limits and format', () => {
    setup({ config: abroad });
    const branch = root.querySelector<HTMLSelectElement>('[name=locationId]')!;
    const date = root.querySelector<HTMLInputElement>('[name=preferredDate]')!;
    const choose = (node: HTMLSelectElement | HTMLInputElement, value: string) => {
      node.value = value;
      node.dispatchEvent(new Event('change', { bubbles: true }));
    };
    choose(branch, 'l-be');
    expect([date.min, date.max]).toEqual(['2026-12-21', '2027-12-21']);
    choose(date, '2026-12-21');
    expect(root.querySelector('.date-shown')!.textContent).toBe('12/21/2026');

    // In the zone of the other branch this day is over.
    choose(branch, 'l-hh');
    expect(date.min).toBe('2026-12-22');
    expect(root.querySelector('.date-shown')!.textContent).toBe('21.12.2026');
    expect(root.querySelector('#preferredDate-error')!.textContent).toBe(MESSAGES.de.invalidDate);
    choose(date, '2026-12-23');
    expect(root.querySelector<HTMLElement>('#preferredDate-error')!.hidden).toBe(true);
  });
});
