import { describe, expect, it } from 'vitest';

import {
  contrast,
  DEFAULT_DESIGN,
  DEFAULT_MAIL,
  DEFAULT_THANKS,
  fillText,
  LOCKED_FIELDS,
  type FormField,
} from './constants.js';
import {
  accentColorSchema,
  DEFAULT_FORM_FIELDS,
  formDesignSchema,
  formFieldListSchema,
  formMailSchema,
  formThanksSchema,
} from './form-fields.js';

const text = (de = '', en = '') => ({ de, en });
const question = (overrides: Partial<FormField> = {}): FormField => ({
  id: 'f_budget001',
  type: 'text',
  label: text('Budget'),
  help: text(),
  required: false,
  options: [],
  width: 'full',
  placeholder: text(),
  ...overrides,
});
const withField = (field: FormField) => [...DEFAULT_FORM_FIELDS, field];
const ok = (fields: unknown) => formFieldListSchema.safeParse(fields).success;

describe('form fields', () => {
  it('accepts the default fields', () => {
    expect(formFieldListSchema.parse(DEFAULT_FORM_FIELDS)).toEqual(DEFAULT_FORM_FIELDS);
  });

  it.each(LOCKED_FIELDS)('rejects a form without %s', (id) => {
    expect(ok(DEFAULT_FORM_FIELDS.filter((f) => f.id !== id))).toBe(false);
  });

  it('rejects duplicate ids, more than 40 fields and an unknown id format', () => {
    expect(ok([...withField(question()), question()])).toBe(false);
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => question({ id: `f_question${i}` }));
    expect(ok([...DEFAULT_FORM_FIELDS, ...many(34)])).toBe(true);
    expect(ok([...DEFAULT_FORM_FIELDS, ...many(35)])).toBe(false);
    expect(ok(withField(question({ id: 'budget' })))).toBe(false);
    // A built-in type under another id would be a second name field.
    expect(ok(withField(question({ type: 'name' })))).toBe(false);
    expect(ok(withField(question({ id: 'name' })))).toBe(false);
  });

  it('forces locked fields to be required and content to be optional', () => {
    const fields = formFieldListSchema.parse([
      ...DEFAULT_FORM_FIELDS.map((f) => (f.id === 'name' ? { ...f, required: false } : f)),
      question({ type: 'heading', required: true }),
    ]);
    expect(fields.find((f) => f.id === 'name')!.required).toBe(true);
    expect(fields.at(-1)!.required).toBe(false);
  });

  it('needs a German label for own questions but not for built-in fields', () => {
    expect(ok(withField(question({ label: text('', 'Budget') })))).toBe(false);
    expect(ok(withField(question({ label: text('  ') })))).toBe(false);
    expect(DEFAULT_FORM_FIELDS.every((f) => f.label.de === '')).toBe(true);
  });

  it('needs 1 to 30 distinct German options for choices', () => {
    const options = (n: number) => Array.from({ length: n }, (_, i) => text(`Option ${i}`));
    for (const type of ['select', 'multiselect'] as const) {
      expect(ok(withField(question({ type, options: [] })))).toBe(false);
      expect(ok(withField(question({ type, options: options(30) })))).toBe(true);
      expect(ok(withField(question({ type, options: options(31) })))).toBe(false);
      expect(ok(withField(question({ type, options: [text('A'), text(' A ')] })))).toBe(false);
    }
    expect(
      ok(DEFAULT_FORM_FIELDS.map((f) => (f.id === 'interest' ? { ...f, options: [] } : f))),
    ).toBe(false);
  });

  it('drops options of fields that have none', () => {
    const fields = formFieldListSchema.parse(withField(question({ options: [text('A')] })));
    expect(fields.at(-1)!.options).toEqual([]);
  });

  it('fills in width and placeholder of a field that has none', () => {
    const { width: _width, placeholder: _placeholder, ...old } = question();
    expect(formFieldListSchema.parse(withField(old as FormField)).at(-1)).toMatchObject({
      width: 'full',
      placeholder: text(),
    });
    expect(ok(withField(question({ width: 'quarter' as never })))).toBe(false);
  });

  it('drops the placeholder of fields that cannot show one', () => {
    const placeholder = text('z. B. 15.000');
    const parsed = (type: FormField['type']) =>
      formFieldListSchema.parse(withField(question({ type, placeholder }))).at(-1)!.placeholder;
    expect(parsed('number')).toEqual(placeholder);
    expect(parsed('date')).toEqual(text());
  });

  it('reads hidden fields from distinct, valid parameters', () => {
    const hidden = (id: string, param?: string) =>
      question({ id, type: 'hidden', required: true, param });
    const saved = formFieldListSchema.parse(withField(hidden('f_hidden001', 'campaign_id')));
    expect(saved.at(-1)).toMatchObject({
      param: 'campaign_id',
      defaultValue: '',
      required: false,
    });
    for (const param of [undefined, '', 'a b', 'a&b', 'ä', 'x'.repeat(61)]) {
      expect(ok(withField(hidden('f_hidden001', param)))).toBe(false);
    }
    const two = (a: string, b: string) => [
      ...withField(hidden('f_hidden001', a)),
      hidden('f_hidden002', b),
    ];
    expect(ok(two('ref', 'ref'))).toBe(false);
    expect(ok(two('ref', 'Ref'))).toBe(true);
    // Other fields do not keep the settings of hidden ones.
    const plain = formFieldListSchema.parse(withField(question({ param: 'ref' }))).at(-1);
    expect(plain).not.toHaveProperty('param');
  });

  it('accepts only designs that can be read', () => {
    const valid = (patch: object) =>
      formDesignSchema.safeParse({ ...DEFAULT_DESIGN, ...patch }).success;
    expect(valid({})).toBe(true);
    expect(valid({ text: '#999999' })).toBe(false);
    expect(valid({ background: '#1a1a1a', text: '#ffffff' })).toBe(false); // white on white fields
    expect(valid({ background: '#1a1a1a', fieldBackground: '#2b2b2b', text: '#ffffff' })).toBe(
      true,
    );
    expect(valid({ width: 399 })).toBe(false);
    expect(valid({ width: 961 })).toBe(false);
    expect(valid({ fieldBorder: 'red' })).toBe(false);
  });

  it('fills placeholders as text; an unknown one stays', () => {
    const values = { name: '{branch} $& <b>', branch: 'Hamburg' };
    expect(fillText('{name}, {branch}, {other}, {toString}', values)).toBe(
      '{branch} $& <b>, Hamburg, {other}, {toString}',
    );
  });

  it('refuses a line break in the subject of the customer email', () => {
    const valid = (subject: string) =>
      formMailSchema.safeParse({ ...DEFAULT_MAIL, subject: text(subject) }).success;
    expect(valid('Ihre Anfrage bei {company}')).toBe(true);
    expect(valid('Anfrage\r\nBcc: x@example.com')).toBe(false);
    expect(
      formMailSchema.safeParse({ ...DEFAULT_MAIL, text: text('Zeile 1\nZeile 2') }).success,
    ).toBe(true);
  });

  it('redirects to https addresses only', () => {
    const valid = (redirectUrl: string) =>
      formThanksSchema.safeParse({ ...DEFAULT_THANKS, redirectUrl }).success;
    expect(valid('')).toBe(true);
    expect(valid('https://www.kuechenstudio-weber.example/danke?a=1')).toBe(true);
    expect(valid('http://www.kuechenstudio-weber.example')).toBe(false);
    expect(valid('javascript:alert(1)')).toBe(false);
    expect(valid('/danke')).toBe(false);
  });

  it('rejects accent colors below 4.5:1 on white', () => {
    expect(contrast('#FFFFFF', '#FFFFFF')).toBeCloseTo(1);
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21);
    expect(contrast('#FFFFFF', '#000000')).toBeCloseTo(21);
    expect(accentColorSchema.safeParse('#FFFF00').success).toBe(false);
    expect(accentColorSchema.safeParse('#1E5A47').success).toBe(true);
    expect(accentColorSchema.safeParse('red').success).toBe(false);
  });
});
