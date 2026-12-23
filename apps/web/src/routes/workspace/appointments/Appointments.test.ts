import { describe, expect, it } from 'vitest';

import { lanesOf, visibleHours } from './Appointments';

const at = (id: string, from: string, to: string) => ({
  id,
  startsAt: `2027-01-15T${from}:00Z`,
  endsAt: `2027-01-15T${to}:00.000Z`,
});

describe('visibleHours', () => {
  it('widens the day for early, late and overnight appointments', () => {
    const zone = 'Europe/Berlin';
    expect(visibleHours([], zone)).toEqual({ first: 8, last: 20 });
    // UTC+1 in January.
    expect(visibleHours([at('a', '05:30', '06:30'), at('b', '19:00', '19:30')], zone)).toEqual({
      first: 6,
      last: 21,
    });
    expect(visibleHours([at('c', '22:30', '23:30')], zone)).toEqual({ first: 8, last: 24 });
  });
});

describe('lanesOf', () => {
  it('puts overlapping appointments side by side and leaves the others full width', () => {
    const lanes = lanesOf([
      at('b', '10:30', '11:30'),
      at('a', '10:00', '11:00'),
      at('c', '11:00', '12:00'),
      at('d', '14:00', '15:00'),
    ]);
    expect(lanes.get('a')).toEqual({ lane: 0, lanes: 2 });
    expect(lanes.get('b')).toEqual({ lane: 1, lanes: 2 });
    // Starts when "a" ends: takes its lane, still in the same group as "b".
    expect(lanes.get('c')).toEqual({ lane: 0, lanes: 2 });
    expect(lanes.get('d')).toEqual({ lane: 0, lanes: 1 });
  });
});
