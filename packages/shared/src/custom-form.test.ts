import { describe, expect, it } from 'vitest';

import { codeIssues, formCodeBodySchema, MAX_CODE_BYTES } from './custom-form.js';

const COMPLETE =
  '<div data-showflow-consents></div><script>showflow.submit({ name: "Anna" });</script>';

describe('codeIssues', () => {
  it('names what the code does not connect', () => {
    expect(codeIssues(COMPLETE)).toEqual([]);
    expect(codeIssues('')).toEqual(['submit', 'consents']);
    expect(codeIssues('<div data-showflow-consents="privacy"></div>')).toEqual(['submit']);
    expect(codeIssues('window.showflow\n  .submit (request)')).toEqual(['consents']);
  });
});

describe('formCodeBodySchema', () => {
  const accepts = (code: string) => formCodeBodySchema.safeParse({ code }).success;

  it('limits the size in bytes, not in characters', () => {
    expect(accepts('a'.repeat(MAX_CODE_BYTES))).toBe(true);
    expect(accepts('a'.repeat(MAX_CODE_BYTES + 1))).toBe(false);
    expect(accepts('ü'.repeat(MAX_CODE_BYTES / 2 + 1))).toBe(false);
  });

  it('drops characters the database cannot store', () => {
    expect(formCodeBodySchema.parse({ code: 'a\u0000b' }).code).toBe('ab');
  });
});
