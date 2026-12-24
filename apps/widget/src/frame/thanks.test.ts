import {
  DEFAULT_DESIGN,
  DEFAULT_THANKS,
  type FormField,
  type FormThanks,
} from '@showflow/shared/constants';
import { describe, expect, it } from 'vitest';

import { MESSAGES } from './i18n';
import { renderThanks, type SentRequest } from './thanks';
import type { FormConfig } from './types';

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

const config: FormConfig = {
  token: '',
  locale: 'de',
  company: 'Küchenstudio Weber',
  locations: [{ id: 'l-hh', name: 'Hamburg', city: 'Hamburg' }],
  fields: [
    field('locationId', 'locationId'),
    field('preferredDate', 'preferredDate'),
    field('interest', 'interest', { options: [text('Küche', 'Kitchen')] }),
    field('name', 'name'),
    field('email', 'email'),
    field('phone', 'phone'),
    field('f_head00001', 'heading', { label: text('Ihre Küche') }),
    field('f_mult00001', 'multiselect', {
      label: text('Geräte', 'Appliances'),
      options: [text('Herd', 'Stove'), text('Ofen', 'Oven')],
    }),
    field('f_numb00001', 'number', { label: text('Budget') }),
    field('f_chec00001', 'checkbox', { label: text('Altgerät abholen') }),
    field('f_date00001', 'date', { label: text('Einzug') }),
    field('f_text00001', 'text', { label: text('Bemerkung') }),
  ],
  texts: { title: text(), intro: text(), button: text(), thanksTitle: text(), thanksText: text() },
  accentColor: '#1E5A47',
  design: DEFAULT_DESIGN,
  thanks: DEFAULT_THANKS,
  timeWindows: ['morning'],
  privacyPolicyUrl: 'https://www.kuechenstudio-weber.example/datenschutz',
  dateRange: { min: '2026-12-21', max: '2027-12-21' },
  consents: {
    privacy: { id: 'c-p', text: '' },
    marketing: { id: 'c-m', text: '' },
    sms: { id: 'c-s', text: '' },
  },
};

const sent: SentRequest = {
  locationId: 'l-hh',
  name: 'Anna Schmidt',
  preferredDate: '2027-01-15',
  timeWindow: 'afternoon',
  interest: 'Küche',
  answers: {
    f_mult00001: ['Herd', 'Ofen'],
    f_numb00001: 15000.5,
    f_chec00001: true,
    f_date00001: '2027-03-01',
  },
};

function render(overrides: Partial<FormConfig> = {}, thanks: Partial<FormThanks> = {}) {
  const root = document.createElement('main');
  const all = { ...config, ...overrides, thanks: { ...DEFAULT_THANKS, ...thanks } };
  renderThanks(root, all, MESSAGES[all.locale], sent);
  return {
    root,
    title: root.querySelector('h1')!.textContent,
    body: root.querySelector('p')!.textContent,
    summary: [...root.querySelectorAll('dl > div')].map((row) =>
      [...row.children].map((cell) => cell.textContent),
    ),
  };
}

describe('thank-you page', () => {
  it('has a standard text without a gap when no response time is set', () => {
    expect(render()).toMatchObject({
      title: 'Vielen Dank!',
      body: 'Ihre Anfrage ist eingegangen. Die Filiale meldet sich in Kürze bei Ihnen.',
      summary: [],
    });
    const responseTime = text('innerhalb von 24 Stunden');
    expect(render({}, { responseTime }).body).toBe(
      'Ihre Anfrage ist eingegangen. Die Filiale meldet sich innerhalb von 24 Stunden bei Ihnen.',
    );
  });

  it('fills the placeholders of own texts as text', () => {
    const { root, title, body } = render({
      texts: {
        ...config.texts,
        thanksTitle: text('Danke, {name}!'),
        thanksText: text('<b>{company}</b> {branch}, {responseTime} {other}'),
      },
    });
    expect(title).toBe('Danke, Anna Schmidt!');
    expect(body).toBe('<b>Küchenstudio Weber</b> Hamburg, in Kürze {other}');
    expect(root.querySelector('b')).toBeNull();
  });

  it('keeps the response time in the language of the text around it', () => {
    const responseTime = text('innerhalb von 24 Stunden');
    expect(render({ locale: 'en' }, { responseTime }).body).toContain('will contact you shortly.');
    const texts = { ...config.texts, thanksText: text('Wir melden uns {responseTime}.') };
    expect(render({ locale: 'en', texts }, { responseTime }).body).toBe(
      'Wir melden uns innerhalb von 24 Stunden.',
    );
  });

  it('sums up branch, date and answers, but no contact details', () => {
    expect(render({}, { showSummary: true }).summary).toEqual([
      ['Filiale', 'Hamburg'],
      ['Wunschtermin', '15.01.2027, Nachmittag'],
      ['Interesse', 'Küche'],
      ['Geräte', 'Herd, Ofen'],
      ['Budget', '15.000,5'],
      ['Altgerät abholen', 'Ja'],
      ['Einzug', '01.03.2027'],
    ]);
    expect(render({ locale: 'en' }, { showSummary: true }).summary.slice(1, 4)).toEqual([
      ['Preferred date', '15/01/2027, Afternoon'],
      ['Interested in', 'Kitchen'],
      ['Appliances', 'Stove, Oven'],
    ]);
  });
});
