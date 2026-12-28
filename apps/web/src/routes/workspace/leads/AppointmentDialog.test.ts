import { describe, expect, it } from 'vitest';

import { initialAppointmentForm } from './AppointmentDialog';

const TZ = 'Europe/Berlin';
const lead = { locationId: 'l-berlin', preferredDate: null, timeWindow: null, preferredTime: null };

describe('initialAppointmentForm', () => {
  it('suggests today while the start is still ahead', () => {
    const form = initialAppointmentForm(lead, undefined, TZ, new Date('2026-12-22T07:30:00Z'));
    expect(form).toMatchObject({ day: '2026-12-22', time: '10:00', duration: 60 });
  });

  it('moves to tomorrow once the start has passed', () => {
    // 22:30 in Berlin.
    const form = initialAppointmentForm(lead, undefined, TZ, new Date('2026-12-22T21:30:00Z'));
    expect(form.day).toBe('2026-12-23');
  });

  it('uses the preferred day and time window, unless they are in the past', () => {
    const now = new Date('2026-12-22T21:30:00Z');
    const wish = { ...lead, timeWindow: 'afternoon' as const };
    expect(
      initialAppointmentForm({ ...wish, preferredDate: '2026-12-29' }, undefined, TZ, now),
    ).toMatchObject({ day: '2026-12-29', time: '14:00' });
    expect(
      initialAppointmentForm({ ...wish, preferredDate: '2026-12-01' }, undefined, TZ, now).day,
    ).toBe('2026-12-23');
  });

  it('starts with the exact time a customer wished for', () => {
    const wish = { ...lead, preferredDate: '2026-12-29', preferredTime: '15:30' };
    const now = new Date('2026-12-22T21:30:00Z');
    expect(initialAppointmentForm(wish, undefined, 'America/New_York', now)).toMatchObject({
      day: '2026-12-29',
      time: '15:30',
    });
  });
});
