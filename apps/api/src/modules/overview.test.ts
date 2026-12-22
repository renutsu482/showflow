import { describe, expect, it } from 'vitest';

import { overviewRange } from './overview.js';

describe('overview range', () => {
  it('defaults to the last 30 days in German time', () => {
    // 23:30 UTC is already the next day in Berlin.
    expect(overviewRange({}, new Date('2026-12-21T23:30:00Z'))).toEqual({
      from: '2026-11-23',
      to: '2026-12-22',
      previousFrom: '2026-10-24',
      previousTo: '2026-11-22',
      days: 30,
    });
  });

  it('compares with the period of the same length before', () => {
    expect(
      overviewRange({ from: '2026-12-01', to: '2026-12-07' }, new Date('2026-12-21T10:00:00Z')),
    ).toEqual({
      from: '2026-12-01',
      to: '2026-12-07',
      previousFrom: '2026-11-24',
      previousTo: '2026-11-30',
      days: 7,
    });
  });
});
