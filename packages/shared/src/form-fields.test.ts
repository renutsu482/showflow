import { describe, expect, it } from 'vitest';

import { LOCKED_FIELDS, type FormField } from './constants.js';
import {
  accentColorSchema,
  contrastOnWhite,
  DEFAULT_FORM_FIELDS,
  formFieldListSchema,
} from './form-fields.js';

const text = (de = '', en = '') => ({ de, en });
const question = (overrides: Partial<FormField> = {}): FormField => ({
  id: 'f_budget001',
  type: 'text',
  label: text('Budget'),
  help: text(),
  required: false,
  options: [],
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

  it('rejects accent colors below 4.5:1 on white', () => {
    expect(contrastOnWhite('#FFFFFF')).toBeCloseTo(1);
    expect(contrastOnWhite('#000000')).toBeCloseTo(21);
    expect(accentColorSchema.safeParse('#FFFF00').success).toBe(false);
    expect(accentColorSchema.safeParse('#1E5A47').success).toBe(true);
    expect(accentColorSchema.safeParse('red').success).toBe(false);
  });
});
