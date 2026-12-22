import { describe, expect, it } from 'vitest';

import { buildIcs, escapeText, foldLine } from './ics.js';

describe('ics', () => {
  it('builds a tentative event in UTC with CRLF line endings', () => {
    const ics = buildIcs({
      uid: 'lead-1@showflow',
      start: new Date('2027-01-15T13:00:00Z'),
      end: new Date('2027-01-15T16:00:00Z'),
      stamp: new Date('2026-12-21T10:00:00Z'),
      summary: 'Beratungstermin (angefragt) – Küchenstudio Weber',
      location: 'Musterstraße 1, 20095 Hamburg',
      status: 'TENTATIVE',
    });
    expect(ics.split('\r\n')).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Showflow//Appointment requests//DE',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      'UID:lead-1@showflow',
      'DTSTAMP:20261221T100000Z',
      'DTSTART:20270115T130000Z',
      'DTEND:20270115T160000Z',
      'SUMMARY:Beratungstermin (angefragt) – Küchenstudio Weber',
      'LOCATION:Musterstraße 1\\, 20095 Hamburg',
      'STATUS:TENTATIVE',
      'TRANSP:OPAQUE',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ]);
  });

  it('escapes text values', () => {
    expect(escapeText('a;b,c\\d\ne')).toBe('a\\;b\\,c\\\\d\\ne');
  });

  it('folds long lines at 75 octets without splitting characters', () => {
    const folded = foldLine(`DESCRIPTION:${'ä'.repeat(60)}`);
    const parts = folded.split('\r\n');
    expect(parts.length).toBeGreaterThan(1);
    for (const [i, part] of parts.entries()) {
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
      if (i > 0) expect(part.startsWith(' ')).toBe(true);
    }
    expect(parts.map((p, i) => (i === 0 ? p : p.slice(1))).join('')).toBe(
      `DESCRIPTION:${'ä'.repeat(60)}`,
    );
  });

  it('cancels an event with the next sequence number', () => {
    const lines = buildIcs({
      uid: 'appointment-1@showflow',
      start: new Date('2027-01-15T13:00:00Z'),
      end: new Date('2027-01-15T14:00:00Z'),
      stamp: new Date('2026-12-21T10:00:00Z'),
      summary: 'Beratungstermin',
      status: 'CANCELLED',
      method: 'CANCEL',
      sequence: 2,
    }).split('\r\n');
    expect(lines).toContain('METHOD:CANCEL');
    expect(lines).toContain('SEQUENCE:2');
    expect(lines).toContain('STATUS:CANCELLED');
  });
});
