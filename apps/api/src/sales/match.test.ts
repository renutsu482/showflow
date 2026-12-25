import { describe, expect, it } from 'vitest';

import { matchSale, matchWindow, type Candidate } from './match.js';

const request = (id: string, day: string, originalId: string | null = null): Candidate => ({
  id,
  originalId,
  createdAt: new Date(`${day}T10:00:00Z`),
});

describe('matching a sale', () => {
  it('has no match without a request', () => {
    expect(matchSale([], [])).toEqual({ status: 'unmatched' });
  });

  it('takes the oldest request of the customer', () => {
    const first = request('a', '2026-03-01');
    const second = request('b', '2026-06-01');
    expect(matchSale([second, first], [])).toEqual({
      status: 'matched',
      leadId: 'a',
      matchedBy: 'email',
    });
    expect(matchSale([], [second])).toEqual({
      status: 'matched',
      leadId: 'b',
      matchedBy: 'phone',
    });
    // One request has both, so the older one with only the phone is the same customer's.
    expect(matchSale([second], [second, first])).toEqual({
      status: 'matched',
      leadId: 'a',
      matchedBy: 'both',
    });
  });

  it('asks when email and phone lead to different customers', () => {
    expect(matchSale([request('b', '2026-06-01')], [request('a', '2026-03-01')])).toEqual({
      status: 'review',
      candidates: ['a', 'b'],
    });
  });

  it('counts a repeated request as its original', () => {
    const original = request('a', '2026-03-01');
    const repeat = request('b', '2026-03-05', 'a');
    expect(matchSale([repeat], [original])).toEqual({
      status: 'matched',
      leadId: 'a',
      matchedBy: 'both',
    });
    expect(matchSale([repeat], [])).toMatchObject({ leadId: 'a' });
  });
});

describe('the time in which a request counts', () => {
  it('covers the day of the sale and the twelve months before, in German time', () => {
    expect(matchWindow('2026-12-21')).toEqual({
      from: new Date('2025-12-20T23:00:00Z'),
      until: new Date('2026-12-21T23:00:00Z'),
    });
    expect(matchWindow('2026-07-01').until).toEqual(new Date('2026-07-01T22:00:00Z'));
  });

  it('starts at the end of February after a leap day', () => {
    expect(matchWindow('2028-02-29').from).toEqual(new Date('2027-02-27T23:00:00Z'));
  });
});
