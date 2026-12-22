import { describe, expect, it } from 'vitest';

import {
  activeHours,
  activeMinutesBetween,
  addActiveMinutes,
  localParts,
  nextActiveTime,
  zonedTime,
} from './time.js';

const berlin = { timeZone: 'Europe/Berlin', fromHour: 8, toHour: 20 };
const at = (iso: string) => new Date(iso);

describe('zonedTime', () => {
  it('converts Berlin wall-clock time in winter and summer', () => {
    expect(zonedTime(2026, 12, 21, 8, 0, 'Europe/Berlin').toISOString()).toBe(
      '2026-12-21T07:00:00.000Z',
    );
    expect(zonedTime(2027, 7, 1, 8, 0, 'Europe/Berlin').toISOString()).toBe(
      '2027-07-01T06:00:00.000Z',
    );
  });

  it('moves a time inside the spring-forward gap forward', () => {
    expect(zonedTime(2027, 3, 28, 2, 30, 'Europe/Berlin').toISOString()).toBe(
      '2027-03-28T01:30:00.000Z',
    );
  });

  it('reads local parts', () => {
    expect(localParts(at('2026-12-31T23:30:00Z'), 'Europe/Berlin')).toMatchObject({
      year: 2027,
      month: 1,
      day: 1,
      hour: 0,
      minute: 30,
    });
  });
});

describe('nextActiveTime', () => {
  it('keeps a time inside the active hours', () => {
    const now = at('2026-12-21T13:00:00Z'); // 14:00 in Berlin
    expect(nextActiveTime(now, berlin)).toBe(now);
  });

  it('waits until 08:00 the same morning', () => {
    expect(nextActiveTime(at('2026-12-21T04:00:00Z'), berlin).toISOString()).toBe(
      '2026-12-21T07:00:00.000Z',
    );
  });

  it('waits until 08:00 the next morning after 20:00', () => {
    expect(nextActiveTime(at('2026-12-21T22:10:00Z'), berlin).toISOString()).toBe(
      '2026-12-22T07:00:00.000Z',
    );
    expect(nextActiveTime(at('2026-12-31T19:00:00Z'), berlin).toISOString()).toBe(
      '2027-01-01T07:00:00.000Z',
    );
  });

  it('uses the branch time zone', () => {
    // 06:30 UTC is 07:30 in Vienna (before 08:00) in winter.
    const vienna = { ...berlin, timeZone: 'Europe/Vienna' };
    expect(nextActiveTime(at('2026-12-21T06:30:00Z'), vienna).toISOString()).toBe(
      '2026-12-21T07:00:00.000Z',
    );
  });
});

describe('addActiveMinutes', () => {
  it('adds minutes inside the active hours', () => {
    expect(addActiveMinutes(at('2026-12-21T09:00:00Z'), 15, berlin).toISOString()).toBe(
      '2026-12-21T09:15:00.000Z',
    );
  });

  it('starts counting at 08:00 for a request at night', () => {
    // 23:10 Berlin -> 08:15 next day.
    expect(addActiveMinutes(at('2026-12-21T22:10:00Z'), 15, berlin).toISOString()).toBe(
      '2026-12-22T07:15:00.000Z',
    );
  });

  it('carries the rest over to the next morning', () => {
    // 19:55 Berlin + 15 min -> 5 min today, 10 min from 08:00.
    expect(addActiveMinutes(at('2026-12-21T18:55:00Z'), 15, berlin).toISOString()).toBe(
      '2026-12-22T07:10:00.000Z',
    );
  });

  it('spans several days for long escalation times', () => {
    // 24 h of active time = two full days of 12 h: 08:00 on day 1 to 20:00 on day 2.
    expect(addActiveMinutes(at('2026-12-21T07:00:00Z'), 1440, berlin).toISOString()).toBe(
      '2026-12-22T19:00:00.000Z',
    );
  });

  it('counts only active minutes between two instants', () => {
    // 23:10 Berlin to 08:05 the next morning: 5 minutes.
    expect(
      activeMinutesBetween(at('2026-12-21T22:10:00Z'), at('2026-12-22T07:05:00Z'), berlin),
    ).toBe(5);
    // 19:50 to 08:10: 10 minutes today, 10 tomorrow.
    expect(
      activeMinutesBetween(at('2026-12-21T18:50:00Z'), at('2026-12-22T07:10:00Z'), berlin),
    ).toBe(20);
    // Inside one day.
    expect(
      activeMinutesBetween(at('2026-12-21T09:00:00Z'), at('2026-12-21T09:12:00Z'), berlin),
    ).toBe(12);
    // Acknowledged at night, before the branch opens: no active time passed.
    expect(
      activeMinutesBetween(at('2026-12-21T22:10:00Z'), at('2026-12-21T23:00:00Z'), berlin),
    ).toBe(0);
    // Over a full day in between.
    expect(
      activeMinutesBetween(at('2026-12-21T18:00:00Z'), at('2026-12-23T07:30:00Z'), berlin),
    ).toBe(60 + 720 + 30);
  });

  it('reads the active hours from the configuration', () => {
    expect(
      activeHours({ NOTIFY_ACTIVE_FROM_HOUR: 9, NOTIFY_ACTIVE_TO_HOUR: 18 }, 'Europe/Berlin'),
    ).toEqual({
      timeZone: 'Europe/Berlin',
      fromHour: 9,
      toHour: 18,
    });
  });
});
