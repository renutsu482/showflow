import { describe, expect, it } from 'vitest';

import { PRODUCT_NAME } from '../config/product';
import de from './de.json';
import en from './en.json';
import { formatCurrency, formatDate, formatDateTime, formatNumber } from './format';
import { chooseLanguage, i18n, storedLanguage, suggestLanguage } from './index';

function keys(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}

describe('translations', () => {
  it('have the same keys in German and English', () => {
    expect(keys(en).sort()).toEqual(keys(de).sort());
  });

  it('never hard-code the product name', () => {
    const all = JSON.stringify([de, en]);
    expect(all).not.toContain(PRODUCT_NAME);
    expect(i18n.t('auth.login.subtitle')).toBe(`Melden Sie sich bei ${PRODUCT_NAME} an.`);
  });

  it('default to German and remember an explicit choice', async () => {
    expect(i18n.language).toBe('de');
    await chooseLanguage('en');
    expect(storedLanguage()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(i18n.t('nav.leads')).toBe('Requests');
  });

  it('let an explicit choice win over a suggested language', async () => {
    await suggestLanguage('en');
    expect(i18n.language).toBe('en');
    await chooseLanguage('de');
    await suggestLanguage('en');
    expect(i18n.language).toBe('de');
  });
});

describe('formats', () => {
  it('use German formats in Europe/Berlin', () => {
    expect(formatCurrency(1234.56)).toBe('1.234,56\u00a0€');
    expect(formatNumber(1234567)).toBe('1.234.567');
    // 13:30 UTC is 14:30 in Berlin in winter.
    expect(formatDate('2026-12-21T13:30:00Z')).toBe('21.12.2026');
    expect(formatDateTime('2026-12-21T13:30:00Z')).toBe('21.12.2026, 14:30');
    // Summer time and a date that changes across midnight.
    expect(formatDateTime('2026-06-30T22:15:00Z')).toBe('01.07.2026, 00:15');
  });
});
