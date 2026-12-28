import { describe, expect, it } from 'vitest';

import type { ReportLead } from './load.js';
import { computeReport, periodStart, periodStarts } from './report.js';

function lead(overrides: Partial<ReportLead> = {}): ReportLead {
  return {
    locationId: 'hamburg',
    channel: 'google',
    channelType: 'paid',
    campaign: null,
    interest: null,
    status: 'new',
    createdAt: new Date('2026-12-21T09:00:00Z'),
    acknowledgedAt: null,
    escalatedAt: null,
    anonymized: false,
    enteredByStaff: false,
    reachedStatuses: [],
    appointmentCount: 0,
    completedAppointmentCount: 0,
    saleCents: null,
    cancelledSaleOnly: false,
    ...overrides,
  };
}

const OPTIONS = {
  from: '2026-11-01',
  to: '2026-12-31',
  interval: 'month' as const,
  branches: [
    { id: 'berlin', name: 'Berlin' },
    { id: 'hamburg', name: 'Hamburg' },
  ],
  interests: new Set(['Küche']),
  hasSales: true,
};

describe('report periods', () => {
  it('starts weeks on Monday, also across a year', () => {
    expect(periodStart('2026-12-28', 'week')).toBe('2026-12-28');
    expect(periodStart('2027-01-03', 'week')).toBe('2026-12-28');
    expect(periodStart('2026-12-31', 'month')).toBe('2026-12-01');
  });

  it('lists every month and week that touches the period', () => {
    expect(periodStarts('2026-01-31', '2026-04-01', 'month')).toEqual([
      '2026-01-01',
      '2026-02-01',
      '2026-03-01',
      '2026-04-01',
    ]);
    expect(periodStarts('2026-12-20', '2026-12-28', 'week')).toEqual([
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
    ]);
  });
});

describe('report numbers', () => {
  it('puts a request into its German month, in winter and summer time', () => {
    const { timeline } = computeReport(
      [
        // 23:30 UTC on the last of the month is the first in Berlin (+1 h).
        lead({ createdAt: new Date('2026-11-30T23:30:00Z') }),
        lead({ createdAt: new Date('2026-11-30T22:30:00Z'), saleCents: 150_050 }),
      ],
      OPTIONS,
    );
    expect(timeline.map((r) => [r.start, r.requests, r.sales, r.revenue?.amount])).toEqual([
      ['2026-11-01', 1, 1, 1500.5],
      ['2026-12-01', 1, 0, 0],
    ]);

    // +2 h in summer.
    const summer = computeReport([lead({ createdAt: new Date('2026-06-30T22:30:00Z') })], {
      ...OPTIONS,
      from: '2026-06-01',
      to: '2026-07-31',
    });
    expect(summer.timeline.map((r) => r.requests)).toEqual([0, 1]);
  });

  it('keeps the same campaign on two channels apart and collects requests without one', () => {
    const { groups } = computeReport(
      [
        lead({ campaign: 'herbst' }),
        lead({ campaign: 'herbst', channel: 'facebook' }),
        lead({ campaign: 'herbst', channel: 'facebook', status: 'sale' }),
        lead(),
        lead({ channel: 'direct', channelType: 'direct' }),
        lead({ campaign: '' }),
      ],
      OPTIONS,
    );
    expect(groups.campaign.map((r) => [r.name, r.channel, r.requests, r.closeRate])).toEqual([
      [null, null, 3, 0],
      ['herbst', 'facebook', 2, 0.5],
      ['herbst', 'google', 1, 0],
    ]);
  });

  it('names only interests of the forms, because staff can type anything', () => {
    const { groups } = computeReport(
      [
        lead({ interest: 'Küche' }),
        lead({ interest: 'Küche für Frau Schmidt' }),
        lead({ interest: 'Sofa' }),
        lead(),
      ],
      OPTIONS,
    );
    expect(JSON.stringify(groups)).not.toContain('Schmidt');
    expect(groups.interest).toHaveLength(3);
    expect(groups.interest[0]).toMatchObject({ name: null, other: true, requests: 2 });
    expect(groups.interest).toContainEqual(
      expect.objectContaining({ name: null, other: false, requests: 1 }),
    );
  });

  it('lists branches without requests, and requests whose branch is gone', () => {
    const { groups, totals } = computeReport([lead(), lead({ locationId: null })], OPTIONS);
    expect(groups.branch.map((r) => [r.name, r.requests])).toEqual([
      [null, 1],
      ['Hamburg', 1],
      ['Berlin', 0],
    ]);
    expect(totals.requests).toBe(2);
  });

  it('has no revenue as long as the business has no sales', () => {
    const { totals, timeline } = computeReport([lead()], { ...OPTIONS, hasSales: false });
    expect(totals.revenue).toBeNull();
    expect(timeline.every((r) => r.revenue === null)).toBe(true);
  });
});
