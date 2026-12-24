import type { FormField } from '@showflow/shared';
import { DEFAULT_FORM_FIELDS } from '@showflow/shared';
import { describe, expect, it } from 'vitest';

import { readAnswers } from './answers.js';

const question = (
  id: string,
  type: FormField['type'],
  more: Partial<FormField> = {},
): FormField => ({
  id,
  type,
  label: { de: `Frage ${id}`, en: `Question ${id}` },
  help: { de: '', en: '' },
  required: false,
  options: [],
  width: 'full',
  placeholder: { de: '', en: '' },
  ...more,
});
const options = ['Matt', 'Hochglanz', 'Holz'].map((de) => ({ de, en: '' }));
const paths = (fields: FormField[], raw: Record<string, unknown>) => {
  const result = readAnswers(fields, raw);
  return result.ok ? [] : result.issues.map((i) => i.path);
};

describe('readAnswers', () => {
  it('keeps form order and stores the German label', () => {
    const fields = [
      ...DEFAULT_FORM_FIELDS,
      question('f_budget001', 'number'),
      question('f_fronts01', 'multiselect', { options }),
      question('f_oldkitch', 'checkbox'),
    ];
    expect(
      readAnswers(fields, {
        f_oldkitch: true,
        f_fronts01: ['Holz', 'Matt'],
        f_budget001: 15000,
      }),
    ).toEqual({
      ok: true,
      answers: [
        { fieldId: 'f_budget001', type: 'number', label: 'Frage f_budget001', value: 15000 },
        {
          fieldId: 'f_fronts01',
          type: 'multiselect',
          label: 'Frage f_fronts01',
          value: ['Matt', 'Holz'],
        },
        { fieldId: 'f_oldkitch', type: 'checkbox', label: 'Frage f_oldkitch', value: true },
      ],
    });
  });

  it('reports answers to questions the form no longer has', () => {
    const fields = [...DEFAULT_FORM_FIELDS, question('f_comment1', 'text')];
    expect(paths(fields, { f_removed1: 'x', f_removed2: 0, f_comment1: 'x' })).toEqual([
      'answers.f_removed1',
      'answers.f_removed2',
    ]);
  });

  it('ignores removed questions that were left empty', () => {
    const raw = { f_removed1: false, f_removed2: ' ', f_removed3: [], f_removed4: null };
    expect(readAnswers(DEFAULT_FORM_FIELDS, raw)).toEqual({ ok: true, answers: [] });
  });

  it('reports a missing required answer', () => {
    const required = { required: true };
    expect(paths([question('f_budget001', 'number', required)], {})).toEqual([
      'answers.f_budget001',
    ]);
    expect(paths([question('f_comment1', 'text', required)], { f_comment1: '  ' })).toHaveLength(1);
    expect(
      paths([question('f_oldkitch', 'checkbox', required)], { f_oldkitch: false }),
    ).toHaveLength(1);
    expect(
      paths([question('f_fronts01', 'multiselect', { ...required, options })], { f_fronts01: [] }),
    ).toHaveLength(1);
  });

  it('rejects unknown options, impossible dates and wrong types', () => {
    const cases: Array<[FormField, unknown]> = [
      [question('f_a0000001', 'select', { options }), 'Beton'],
      [question('f_a0000001', 'multiselect', { options }), ['Matt', 'Beton']],
      [question('f_a0000001', 'multiselect', { options }), 'Matt'],
      [question('f_a0000001', 'date'), '2027-02-30'],
      [question('f_a0000001', 'date'), '1.2.2027'],
      [question('f_a0000001', 'number'), Number.POSITIVE_INFINITY],
      [question('f_a0000001', 'number'), '5'],
      [question('f_a0000001', 'text'), 5],
      [question('f_a0000001', 'checkbox'), 'yes'],
    ];
    for (const [field, value] of cases) {
      expect(paths([field], { f_a0000001: value })).toEqual(['answers.f_a0000001']);
    }
  });

  it('leaves out empty optional answers', () => {
    const fields = [
      question('f_a0000001', 'text'),
      question('f_a0000002', 'multiselect', { options }),
      question('f_a0000003', 'checkbox'),
      question('f_a0000004', 'date'),
    ];
    const raw = { f_a0000001: ' ', f_a0000002: [], f_a0000003: false, f_a0000004: '' };
    // An unticked box is an answer too.
    expect(readAnswers(fields, raw)).toEqual({
      ok: true,
      answers: [
        { fieldId: 'f_a0000003', type: 'checkbox', label: 'Frage f_a0000003', value: false },
      ],
    });
  });

  it('limits text to 200 and long text to 2000 characters', () => {
    const fits = (type: 'text' | 'textarea', length: number) =>
      readAnswers([question('f_a0000001', type)], { f_a0000001: 'a'.repeat(length) }).ok;
    expect([fits('text', 200), fits('text', 201)]).toEqual([true, false]);
    expect([fits('textarea', 2000), fits('textarea', 2001)]).toEqual([true, false]);
  });

  it('drops characters the database cannot store', () => {
    const fields = [...DEFAULT_FORM_FIELDS, question('f_comment1', 'textarea')];
    expect(readAnswers(fields, { f_comment1: 'Zeile 1\nZeile\0 2 \ud83c' })).toMatchObject({
      answers: [{ value: 'Zeile 1\nZeile 2' }],
    });
    expect(readAnswers(fields, { f_comment1: '\0' })).toEqual({ ok: true, answers: [] });
  });

  it('takes hidden values, else the default, and never refuses them', () => {
    const fields = [
      question('f_hidden001', 'hidden', { param: 'campaign_id', defaultValue: 'web' }),
      question('f_comment1', 'text'),
      question('f_hidden002', 'hidden', { param: 'ref', defaultValue: '' }),
    ];
    const values = (hidden: Record<string, unknown>) => {
      const result = readAnswers(fields, { f_comment1: 'x' }, hidden);
      return result.ok ? result.answers.map((a) => a.value) : result.issues;
    };
    expect(values({ f_hidden001: ' 42 ', f_hidden002: 'flyer' })).toEqual(['42', 'x', 'flyer']);
    expect(values({})).toEqual(['web', 'x']);
    expect(values({ f_removed1: 'x', f_hidden001: { a: 1 }, f_hidden002: 7 })).toEqual([
      'web',
      'x',
    ]);
    expect(values({ f_hidden001: 'a'.repeat(500) })).toEqual(['a'.repeat(200), 'x']);
    // PostgreSQL refuses these in JSON.
    expect(values({ f_hidden001: 'a\u0000b\ud83d' })).toEqual(['ab', 'x']);
    // A question cannot be answered as a hidden field, nor the other way round.
    expect(paths(fields, { f_hidden001: 'x' })).toEqual(['answers.f_hidden001']);
  });

  it('neither requires nor keeps answers to questions that are not shown', () => {
    const fields = [
      question('f_fronts01', 'select', { options }),
      question('f_colour01', 'select', {
        options,
        required: true,
        showIf: { fieldId: 'f_fronts01', values: ['Matt', 'Hochglanz'] },
      }),
      question('f_comment1', 'text', {
        required: true,
        showIf: { fieldId: 'f_colour01', values: ['Holz'] },
      }),
    ];
    const kept = (raw: Record<string, unknown>) => {
      const result = readAnswers(fields, raw);
      return result.ok ? result.answers.map((a) => a.fieldId) : result.issues.map((i) => i.path);
    };
    const all = { f_colour01: 'Holz', f_comment1: 'x' };
    expect(kept({ ...all, f_fronts01: 'Matt' })).toEqual([
      'f_fronts01',
      'f_colour01',
      'f_comment1',
    ]);
    expect(kept({ ...all, f_fronts01: 'Holz' })).toEqual(['f_fronts01']);
    expect(kept({ f_colour01: 7, f_comment1: 7 })).toEqual([]);
    expect(kept({ f_fronts01: 'Matt' })).toEqual(['answers.f_colour01']);
  });

  it('is not confused by names of object properties', () => {
    expect(
      readAnswers([question('f_a0000001', 'text')], Object.create({ f_a0000001: 'x' })),
    ).toEqual({
      ok: true,
      answers: [],
    });
  });
});
