import { contrast, DEFAULT_ACCENT, DEFAULT_DESIGN } from '@showflow/shared/constants';
import { describe, expect, it } from 'vitest';

import { applyDesign } from './design';

const root = document.documentElement;
const variable = (name: string) => root.style.getPropertyValue(name);

describe('form design', () => {
  it('leaves the standard look to the style sheet', () => {
    applyDesign({ ...DEFAULT_DESIGN, radius: 12, labels: 'left' }, '#0B4F7C');
    expect(variable('--radius-control')).toBe('12px');
    expect(root.dataset.labels).toBe('left');

    applyDesign(DEFAULT_DESIGN, DEFAULT_ACCENT);
    expect(root.style.length).toBe(0);
    expect(root.dataset.labels).toBe('top');
  });

  it('keeps inputs at 16px so that iOS does not zoom', () => {
    applyDesign({ ...DEFAULT_DESIGN, fontSize: 13 }, DEFAULT_ACCENT);
    expect(variable('--font-size-md')).toBe('13px');
    expect(variable('--field-font-size')).toBe('16px');
    applyDesign({ ...DEFAULT_DESIGN, fontSize: 18 }, DEFAULT_ACCENT);
    expect(variable('--field-font-size')).toBe('18px');
  });

  it.each([
    ['dark', '#1A1A1A', '#FFFFFF', '#2B2B2B'],
    ['medium', '#8A8A8A', '#000000', '#FFFFFF'],
    ['colored', '#FFE08A', '#333333', '#FFFFFF'],
  ])('keeps links, help, errors and placeholders readable on a %s page', (_name, ...colors) => {
    const [background, text, fieldBackground] = colors as [string, string, string];
    applyDesign({ ...DEFAULT_DESIGN, background, text, fieldBackground }, DEFAULT_ACCENT);
    for (const name of ['--color-link', '--color-text-secondary', '--color-error']) {
      expect(contrast(variable(name), background), name).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(variable('--color-placeholder'), fieldBackground)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ['#767676', '#FFFFFF', '#333333'],
    ['#1E5A47', '#1A1A1A', '#FFFFFF'],
    ['#000000', '#757575', '#FFFFFF'],
    ['#FFFFFF', '#767676', '#FFFFFF'],
  ])('keeps the chosen time readable with accent %s on %s', (accent, background, text) => {
    applyDesign({ ...DEFAULT_DESIGN, background, text, fieldBackground: background }, accent);
    expect(
      contrast(variable('--color-chosen'), variable('--color-accent-tint')),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('uses the dark browser controls on dark fields only', () => {
    const dark = { background: '#1A1A1A', text: '#FFFFFF', fieldBackground: '#2B2B2B' };
    applyDesign({ ...DEFAULT_DESIGN, ...dark }, DEFAULT_ACCENT);
    expect(variable('--field-scheme')).toBe('dark');
    applyDesign({ ...DEFAULT_DESIGN, radius: 0 }, DEFAULT_ACCENT);
    expect(variable('--field-scheme')).toBe('light');
  });
});
