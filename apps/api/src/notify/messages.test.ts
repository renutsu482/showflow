import { describe, expect, it } from 'vitest';

import { customerEmail, staffEmail, staffSms, timeWindowLabel, type LeadInfo } from './messages.js';

const lead: LeadInfo = {
  name: 'Anna Schmidt',
  email: 'anna@example.com',
  phone: '+493012345678',
  preferredDate: '2027-01-15',
  timeWindow: 'afternoon',
  interest: 'Küche',
  channel: 'google',
  createdAt: new Date('2026-12-21T09:15:00Z'),
  duplicateOf: null,
};
const branch = {
  tenantName: 'Küchenstudio Weber',
  locationName: 'Hamburg',
  address: 'Musterstraße 1, 20095 Hamburg',
  timeZone: 'Europe/Berlin',
};
const ackUrl = 'https://app.showflow.example/ack?token=abc';

describe('notification messages', () => {
  it('labels time windows with German times', () => {
    expect(timeWindowLabel('afternoon', 'de')).toBe('Nachmittag (14:00–17:00 Uhr)');
    expect(timeWindowLabel('morning', 'en')).toBe('Morning (09:00–12:00)');
  });

  it('puts the request details and the acknowledge link into the staff email', () => {
    const mail = staffEmail({
      to: 'lars@weber.example',
      locale: 'de',
      kind: 'new_lead',
      lead,
      branch,
      ackUrl,
      escalationMinutes: 15,
    });
    expect(mail.subject).toBe('Neue Anfrage für Hamburg: Anna Schmidt');
    expect(mail.text).toContain('Telefon: +493012345678');
    expect(mail.text).toContain('Wunschtermin: 15.01.2027, Nachmittag (14:00–17:00 Uhr)');
    expect(mail.text).toContain('Eingegangen: 21.12.2026, 10:15');
    expect(mail.text).toContain(`Anfrage bestätigen: ${ackUrl}`);
    expect(mail.html).toContain(`href="${ackUrl}"`);
  });

  it('marks escalations and repeat requests', () => {
    const mail = staffEmail({
      to: 'owner@weber.example',
      locale: 'en',
      kind: 'escalation',
      lead: { ...lead, duplicateOf: new Date('2026-12-01T08:00:00Z') },
      branch,
      ackUrl,
      escalationMinutes: 15,
    });
    expect(mail.subject).toBe('Not acknowledged: request for Hamburg from Anna Schmidt');
    expect(mail.text).toContain('after 15 minutes');
    expect(mail.text).toContain(
      'Repeat request: the same person already asked on 01.12.2026, 09:00.',
    );
  });

  it('keeps customer data out of text messages', () => {
    for (const kind of ['new_lead', 'escalation'] as const) {
      for (const locale of ['de', 'en'] as const) {
        const text = staffSms({ locale, kind, branch, ackUrl, escalationMinutes: 15 });
        expect(text).toContain('Küchenstudio Weber Hamburg');
        expect(text).toContain(ackUrl);
        expect(text).not.toMatch(/Anna|Schmidt|\+49|anna@|Küche\b/);
      }
    }
  });

  it('confirms the request to the customer with an optional calendar file', () => {
    const mail = customerEmail({ locale: 'de', lead, branch, ics: 'BEGIN:VCALENDAR' });
    expect(mail.to).toBe('anna@example.com');
    expect(mail.subject).toBe('Ihre Terminanfrage bei Küchenstudio Weber');
    expect(mail.text).toContain('Guten Tag Anna Schmidt,');
    expect(mail.text).toContain('Filiale: Hamburg, Musterstraße 1, 20095 Hamburg');
    expect(mail.attachments).toEqual([
      {
        filename: 'termin.ics',
        content: 'BEGIN:VCALENDAR',
        contentType: 'text/calendar; charset=utf-8',
      },
    ]);
    const withoutDate = customerEmail({
      locale: 'en',
      lead: { ...lead, preferredDate: null, timeWindow: null },
      branch,
      ics: null,
    });
    expect(withoutDate.attachments).toBeUndefined();
    expect(withoutDate.text).not.toContain('Preferred time');
  });

  it('escapes HTML in user-provided values', () => {
    const mail = customerEmail({
      locale: 'de',
      lead: { ...lead, name: '<b>Anna</b>' },
      branch,
      ics: null,
    });
    expect(mail.html).toContain('&#60;b&#62;Anna&#60;/b&#62;');
    expect(mail.html).not.toContain('<b>Anna');
  });
});
