import { DEFAULT_ACCENT, DEFAULT_DESIGN, isAccentColor, formDesignSchema } from '@showflow/shared';
import { describe, expect, it } from 'vitest';

import { THEMES } from './themes';

describe('form themes', () => {
  it.each(THEMES)('$id can be saved', ({ accentColor, design }) => {
    expect(formDesignSchema.safeParse(design).success).toBe(true);
    expect(isAccentColor(accentColor)).toBe(true);
  });

  it('starts with the standard look', () => {
    expect(THEMES[0]).toMatchObject({ accentColor: DEFAULT_ACCENT, design: DEFAULT_DESIGN });
  });
});
