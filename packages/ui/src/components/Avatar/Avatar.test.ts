import { describe, expect, it } from 'vitest';

import { initials } from './Avatar';

describe('initials', () => {
  it('uses the first letters of the first and last word', () => {
    expect(initials('Küchenstudio Weber')).toBe('KW');
    expect(initials('Jonas Peter Weber')).toBe('JW');
    expect(initials('aylin')).toBe('A');
    expect(initials('  ')).toBe('?');
  });
});
