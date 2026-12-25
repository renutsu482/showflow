import { describe, expect, it } from 'vitest';

import {
  computeOverview,
  computeTotals,
  furthestRank,
  median,
  type OverviewLead,
} from './compute.js';

const hours = () => ({ timeZone: 'Europe/Berlin', fromHour: 8, toHour: 20 });
const at = (iso: string) => new Date(iso);

function lead(overrides: Partial<OverviewLead> = {}): OverviewLead {
  return {
    locationId: 'hamburg',
    channel: 'google',
    channelType: 'paid',
    status: 'new',
    createdAt: at('2026-12-21T09:00:00Z'),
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

const LOCATIONS = [
  { id: 'hamburg', name: 'Hamburg', timezone: 'Europe/Berlin', escalationMinutes: 15 },
  { id: 'berlin', name: 'Berlin', timezone: 'Europe/Berlin', escalationMinutes: 15 },
];

describe('overview numbers', () => {
  it('counts a request entered by staff, but not its response time', () => {
    const at9 = at('2026-12-21T09:00:00Z');
    const totals = computeTotals(
      [lead({ enteredByStaff: true, acknowledgedAt: at9, status: 'contacted' })],
      hours,
    );
    expect(totals).toMatchObject({ requests: 1, responseMinutes: null });
  });

  it('leaves requests entered by staff out of the share acknowledged in time', () => {
    const acknowledged = { acknowledgedAt: at('2026-12-21T09:10:00Z') };
    const staff = { enteredByStaff: true, acknowledgedAt: at('2026-12-21T09:00:00Z') };
    const { branches } = computeOverview(
      [lead(acknowledged), lead(staff), lead({ ...staff, locationId: 'berlin' })],
      LOCATIONS,
      hours,
    );
    expect(branches.map((b) => [b.locationId, b.requests, b.acknowledgedInTimeRate])).toEqual([
      ['hamburg', 2, 1],
      ['berlin', 1, null],
    ]);
  });

  it('takes the median', () => {
    expect(median([])).toBeNull();
    expect(median([5])).toBe(5);
    expect(median([30, 5, 10])).toBe(10);
    expect(median([4, 10, 6, 100])).toBe(8);
  });

  it('counts the furthest stage a request ever reached', () => {
    expect(furthestRank(lead())).toBe(0);
    // Cancelled after an appointment: still an appointment.
    expect(
      furthestRank(lead({ status: 'cancelled', reachedStatuses: ['appointment', 'cancelled'] })),
    ).toBe(2);
    // Moved back by hand from sale to contacted.
    expect(
      furthestRank(lead({ status: 'contacted', reachedStatuses: ['sale', 'contacted'] })),
    ).toBe(4);
    // Appointment records count even without a status change.
    expect(furthestRank(lead({ appointmentCount: 1 }))).toBe(2);
    expect(furthestRank(lead({ appointmentCount: 1, completedAppointmentCount: 1 }))).toBe(3);
    expect(furthestRank(lead({ status: 'cancelled' }))).toBe(0);
  });

  it('does not count a request without personal data as open', () => {
    const rows = [lead(), lead({ anonymized: true })];
    const result = computeOverview(rows, [], hours);
    expect(result.openUnacknowledged).toBe(1);
    expect(result.totals.requests).toBe(2);
  });

  it('adds up net revenue and does not count cancelled orders as sales', () => {
    const rows = [
      lead({ saleCents: 100_050 }),
      lead({ channel: 'instagram', channelType: 'organic', status: 'sale', saleCents: 2_000 }),
      lead({ status: 'sale', cancelledSaleOnly: true }),
    ];
    const result = computeOverview(rows, LOCATIONS, hours, true);
    expect(result.totals).toMatchObject({ sales: 2, visited: 3 });
    expect(result.revenue).toEqual({ amount: 1020.5, currency: 'EUR' });
    expect(result.channels.map((c) => c.revenue?.amount)).toEqual([1000.5, 20]);
    expect(result.branches.map((b) => b.revenue?.amount)).toEqual([1020.5, 0]);
    expect(computeOverview(rows, LOCATIONS, hours).revenue).toBeNull();
  });

  it('builds totals, funnel, channels and branches', () => {
    const leads = [
      // Acknowledged after 5 active minutes (23:10 -> 08:05 Berlin), sold.
      lead({
        status: 'sale',
        createdAt: at('2026-12-21T22:10:00Z'),
        acknowledgedAt: at('2026-12-22T07:05:00Z'),
      }),
      // Acknowledged after 30 minutes, escalated, appointment then cancelled.
      lead({
        status: 'cancelled',
        reachedStatuses: ['appointment', 'cancelled'],
        acknowledgedAt: at('2026-12-21T09:30:00Z'),
        escalatedAt: at('2026-12-21T09:15:00Z'),
      }),
      // Open, organic, other branch.
      lead({ locationId: 'berlin', channel: 'instagram', channelType: 'organic' }),
      // No branch, direct, visited.
      lead({
        locationId: null,
        channel: 'direct',
        channelType: 'direct',
        status: 'visited',
        acknowledgedAt: at('2026-12-21T09:10:00Z'),
      }),
    ];
    const result = computeOverview(leads, LOCATIONS, hours);

    expect(result.totals).toEqual({
      requests: 4,
      appointments: 3,
      visited: 2,
      sales: 1,
      closeRate: 0.25,
      responseMinutes: 10,
    });
    expect(result.openUnacknowledged).toBe(1);
    expect(result.funnel).toEqual([
      { stage: 'requests', total: 4, byType: { paid: 2, organic: 1, direct: 1 } },
      { stage: 'appointments', total: 3, byType: { paid: 2, organic: 0, direct: 1 } },
      { stage: 'visited', total: 2, byType: { paid: 1, organic: 0, direct: 1 } },
      { stage: 'sales', total: 1, byType: { paid: 1, organic: 0, direct: 0 } },
    ]);
    expect(result.channels.map((c) => [c.channel, c.channelType, c.requests, c.sales])).toEqual([
      ['google', 'paid', 2, 1],
      ['direct', 'direct', 1, 0],
      ['instagram', 'organic', 1, 0],
    ]);
    expect(result.channels[0]!.revenue).toBeNull();
    expect(result.branches).toEqual([
      {
        locationId: 'hamburg',
        name: 'Hamburg',
        requests: 2,
        appointments: 2,
        visited: 1,
        sales: 1,
        responseMinutes: 17.5,
        acknowledgedInTimeRate: 0.5,
        escalated: 1,
        revenue: null,
      },
      {
        locationId: 'berlin',
        name: 'Berlin',
        requests: 1,
        appointments: 0,
        visited: 0,
        sales: 0,
        responseMinutes: null,
        acknowledgedInTimeRate: 0,
        escalated: 0,
        revenue: null,
      },
    ]);
  });

  it('returns empty totals without requests', () => {
    expect(computeTotals([], hours)).toEqual({
      requests: 0,
      appointments: 0,
      visited: 0,
      sales: 0,
      closeRate: null,
      responseMinutes: null,
    });
    expect(computeOverview([], LOCATIONS, hours).branches[0]!.acknowledgedInTimeRate).toBeNull();
  });
});
