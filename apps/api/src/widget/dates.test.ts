import { describe, expect, it } from 'vitest';

import { addDays, isCalendarDate, todayIn } from './dates.js';

describe('widget dates', () => {
  it('uses the calendar day of the time zone', () => {
    // 23:30 UTC on 31 Dec is already 1 Jan in Berlin.
    const now = new Date('2026-12-31T23:30:00Z');
    expect(todayIn('Europe/Berlin', now)).toBe('2027-01-01');
    expect(todayIn('UTC', now)).toBe('2026-12-31');
  });

  it('adds days across months and leap years', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-12-21', 365)).toBe('2027-12-21');
  });

  it('rejects impossible dates', () => {
    expect(isCalendarDate('2026-02-30')).toBe(false);
    expect(isCalendarDate('2026-02-28')).toBe(true);
  });
});
