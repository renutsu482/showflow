import { describe, expect, it } from 'vitest';

import { MESSAGES } from './i18n';

const keys = (value: unknown, prefix = ''): string[] =>
  typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([k, v]) => keys(v, `${prefix}${k}.`))
    : [prefix];

describe('widget messages', () => {
  it('has the same keys in German and English', () => {
    expect(keys(MESSAGES.en).sort()).toEqual(keys(MESSAGES.de).sort());
  });
});
