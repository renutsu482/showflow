import {
  DEFAULT_DESIGN,
  DEFAULT_FORM_FIELDS,
  DEFAULT_MAIL,
  DEFAULT_THANKS,
  type FormField,
} from '@showflow/shared';
import { describe, expect, it } from 'vitest';

import type { PreviewData, WidgetForm } from '../../../api/types';
import {
  addField,
  draftErrors,
  moveField,
  patchField,
  previewConfig,
  removeField,
  toBody,
  toDraft,
} from './draft';

const ids = (fields: FormField[]) => fields.map((f) => f.id);
const text = (de: string, en = '') => ({ de, en });

const FORM: WidgetForm = {
  id: 'f-website',
  publicKey: 'Ab3dEf6hIj9k',
  name: 'Website',
  active: true,
  allowedOrigins: ['https://www.kuechenstudio-weber.example'],
  privacyPolicyUrl: 'https://www.kuechenstudio-weber.example/datenschutz',
  fields: DEFAULT_FORM_FIELDS,
  texts: {
    title: text(''),
    intro: text(''),
    button: text(''),
    thanksTitle: text(''),
    thanksText: text(''),
  },
  accentColor: '#1E5A47',
  design: DEFAULT_DESIGN,
  thanks: DEFAULT_THANKS,
  mail: DEFAULT_MAIL,
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-01T09:00:00Z',
};

describe('form draft', () => {
  it('adds a built-in field only once', () => {
    expect(addField(DEFAULT_FORM_FIELDS, 'interest', 0)).toBe(DEFAULT_FORM_FIELDS);
    const without = removeField(DEFAULT_FORM_FIELDS, 'interest');
    expect(ids(addField(without, 'interest', 1))[1]).toBe('interest');

    const twice = addField(addField(DEFAULT_FORM_FIELDS, 'text', 6), 'text', 6);
    expect(twice).toHaveLength(8);
    expect(twice[6]!.id).toMatch(/^f_[a-z0-9]{10}$/);
    expect(twice[6]!.id).not.toBe(twice[7]!.id);
  });

  it('stops at 40 fields', () => {
    let fields = DEFAULT_FORM_FIELDS;
    for (let i = 0; i < 50; i++) fields = addField(fields, 'text', 0);
    expect(fields).toHaveLength(40);
  });

  it('does not remove locked fields', () => {
    expect(removeField(DEFAULT_FORM_FIELDS, 'email')).toBe(DEFAULT_FORM_FIELDS);
    expect(ids(removeField(DEFAULT_FORM_FIELDS, 'interest'))).not.toContain('interest');
  });

  it('moves within bounds', () => {
    expect(ids(moveField(DEFAULT_FORM_FIELDS, 'phone', 0))[0]).toBe('phone');
    expect(ids(moveField(DEFAULT_FORM_FIELDS, 'locationId', 99)).at(-1)).toBe('locationId');
    expect(ids(moveField(DEFAULT_FORM_FIELDS, 'locationId', -1))).toEqual(ids(DEFAULT_FORM_FIELDS));
  });

  it('reports missing labels and options', () => {
    let fields = addField(DEFAULT_FORM_FIELDS, 'select', 0);
    const id = fields[0]!.id;
    const errors = () => draftErrors({ ...toDraft(FORM), fields });
    expect(errors().get(id)).toBe('forms.errors.label');
    fields = patchField(fields, id, { label: text('Stil') });
    expect(errors().get(id)).toBe('forms.errors.options');
    fields = patchField(fields, id, { options: [text('', 'Wood')] });
    expect(errors().get(id)).toBe('forms.errors.options');
    fields = patchField(fields, id, { options: [text('Holz'), text('Holz ')] });
    expect(errors().get(id)).toBe('forms.errors.optionsDiffer');
    fields = patchField(fields, id, { options: [text('Holz'), text('')] });
    expect(errors().size).toBe(0);
  });

  it('reports a color that is hard to read, a bad domain and a bad address', () => {
    const errors = draftErrors({
      ...toDraft(FORM),
      name: ' ',
      accentColor: '#FFEE00',
      origins: 'kein domain',
      privacyPolicyUrl: 'datenschutz',
    });
    expect([...errors.keys()]).toEqual(['accentColor', 'name', 'origins', 'privacyPolicyUrl']);
  });

  it('reports design colors that cannot be read', () => {
    const errors = draftErrors({
      ...toDraft(FORM),
      design: { ...DEFAULT_DESIGN, text: '#999999', fieldBorder: 'grau' },
    });
    expect([...errors]).toEqual([
      ['design.background', 'forms.errors.contrast'],
      ['design.fieldBackground', 'forms.errors.contrast'],
      ['design.fieldBorder', 'forms.errors.colorValue'],
    ]);
  });

  it('previews an unfinished draft', () => {
    const draft = {
      ...toDraft(FORM),
      accentColor: '#12',
      privacyPolicyUrl: 'javascript:alert(1)',
      design: { ...DEFAULT_DESIGN, radius: 12, background: '#' },
    };
    const data = {
      locale: 'de' as const,
      company: 'Küchenstudio Weber',
      locations: [],
      timeWindows: [],
      dateRange: { min: '2026-12-21', max: '2027-12-21' },
      consents: {} as PreviewData['consents'],
    };
    const config = previewConfig(draft, data, 'Musterfiliale');
    expect(config.accentColor).toBe('#1E5A47');
    expect(config.design).toEqual({ ...DEFAULT_DESIGN, radius: 12 });
    expect(config.privacyPolicyUrl).toBe('#');
    expect(config.locations).toEqual([{ id: 'sample', name: 'Musterfiliale', city: '' }]);
  });

  it('sends clean lists', () => {
    const fields = patchField(addField(DEFAULT_FORM_FIELDS, 'select', 0), '', {});
    fields[0] = { ...fields[0]!, options: [text(' Holz '), text(' ')] };
    const body = toBody({ ...toDraft(FORM), origins: 'a.example\n\n b.example ', fields });
    expect(body.allowedOrigins).toEqual(['a.example', 'b.example']);
    expect(body.fields![0]!.options).toEqual([text('Holz')]);
  });
});
