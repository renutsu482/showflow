import { describe, expect, it } from 'vitest';

import { branchDate, branchDateTime, branchTime, COUNTRY_ZONES, wishTimes } from './branch.js';

describe('branch formats', () => {
  it('writes a day like the country of the branch', () => {
    expect(branchDate('2026-12-28', 'DE')).toBe('28.12.2026');
    expect(branchDate('2026-12-28', 'CH')).toBe('28.12.2026');
    expect(branchDate('2026-12-28', 'US')).toBe('12/28/2026');
    expect(branchDate('2026-12-28', 'GB')).toBe('28/12/2026');
  });

  it('writes a time like the country of the branch', () => {
    expect(branchTime('15:00', 'DE')).toBe('15:00');
    expect(branchTime('09:00', 'GB')).toBe('09:00');
    expect(branchTime('09:00', 'ES')).toBe('09:00');
    // With a plain space: ICU's narrow one breaks in some mail programs.
    expect(branchTime('15:00', 'US')).toBe('3:00 PM');
    expect(branchTime('00:30', 'CA')).toMatch(/^12:30 a\.?m\.?$/i);
  });

  it('writes a moment in the zone and format of the branch', () => {
    const at = new Date('2026-12-28T20:00:00Z');
    expect(branchDateTime(at, 'Europe/Berlin', 'DE')).toBe('28.12.2026, 21:00');
    expect(branchDateTime(at, 'America/New_York', 'US')).toBe('12/28/2026, 3:00 PM');
  });

  it('falls back to the German format', () => {
    expect(branchDate('2026-12-28', 'XX')).toBe('28.12.2026');
    expect(branchTime('15:00', '')).toBe('15:00');
  });

  it('only lists time zones that exist', () => {
    for (const zone of Object.values(COUNTRY_ZONES).flat()) {
      expect(() => new Intl.DateTimeFormat('de-DE', { timeZone: zone })).not.toThrow();
    }
    expect(COUNTRY_ZONES.US).toHaveLength(7);
  });
});

describe('wishTimes', () => {
  const branch = { wishDays: [1, 7], wishTimes: ['10:00', '14:00'] };
  it('has the times of the branch on its days only', () => {
    expect(wishTimes(branch, '2026-12-28')).toEqual(['10:00', '14:00']); // Monday
    expect(wishTimes(branch, '2026-12-29')).toEqual([]);
    expect(wishTimes(branch, '2027-01-03')).toEqual(['10:00', '14:00']); // Sunday
  });
});
