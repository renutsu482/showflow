import { DEFAULT_MAIL, DEFAULT_THANKS } from '@showflow/shared';
import { describe, expect, it } from 'vitest';

import {
  appointmentEmail,
  copyEmail,
  customerEmail,
  staffEmail,
  staffSms,
  timeWindowLabel,
  type LeadInfo,
} from './messages.js';

const lead: LeadInfo = {
  name: 'Anna Schmidt',
  email: 'anna@example.com',
  phone: '+493012345678',
  preferredDate: '2027-01-15',
  timeWindow: 'afternoon',
  interest: 'Küche',
  interestLabel: null,
  channel: 'google',
  createdAt: new Date('2026-12-21T09:15:00Z'),
  duplicateOf: null,
};
const branch = {
  tenantName: 'Küchenstudio Weber',
  locationName: 'Hamburg',
  address: 'Musterstraße 1, 20095 Hamburg',
  timeZone: 'Europe/Berlin',
  country: 'DE',
};
const standard = { mail: DEFAULT_MAIL, responseTime: DEFAULT_THANKS.responseTime };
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

  it('calls the interest what the form called it', () => {
    const renamed = { ...lead, interestLabel: 'Welcher Raum?' };
    const text = (l: LeadInfo) => [
      staffEmail({
        to: 'lars@weber.example',
        locale: 'de',
        kind: 'new_lead',
        lead: l,
        branch,
        ackUrl,
        escalationMinutes: 15,
      }).text,
      customerEmail({ ...standard, locale: 'de', lead: l, branch, ics: null }).text,
    ];
    for (const mail of text(renamed)) expect(mail).toContain('Welcher Raum?: Küche');
    for (const mail of text(lead)) expect(mail).toContain('Interesse: Küche');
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
    const mail = customerEmail({ ...standard, locale: 'de', lead, branch, ics: 'BEGIN:VCALENDAR' });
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
      ...standard,
      locale: 'en',
      lead: { ...lead, preferredDate: null, timeWindow: null },
      branch,
      ics: null,
    });
    expect(withoutDate.attachments).toBeUndefined();
    expect(withoutDate.text).not.toContain('Preferred time');
    // A time of day without a day is still passed on.
    const windowOnly = staffEmail({
      to: 'lars@weber.example',
      locale: 'de',
      kind: 'new_lead',
      lead: { ...lead, preferredDate: null, timeWindow: 'morning' },
      branch,
      ackUrl,
      escalationMinutes: 15,
    });
    expect(windowOnly.text).toContain('Wunschtermin: Vormittag (09:00–12:00 Uhr)');
  });

  it("uses the form's own subject and text for the customer and keeps the details", () => {
    const mail = {
      subject: { de: 'Danke, {name}', en: '' },
      text: {
        de: 'Wir von {company} melden uns {responseTime}.\n\nBitte <b>mitbringen</b>:\nGrundriss',
        en: '',
      },
    };
    const send = (locale: 'de' | 'en', overrides: object = {}) =>
      customerEmail({
        ...standard,
        mail,
        locale,
        lead: { ...lead, name: 'Anna\r\nBcc: x@example.com' },
        branch,
        ics: null,
        ...overrides,
      });
    const own = send('de');
    expect(own.subject).toBe('Danke, Anna Bcc: x@example.com');
    expect(own.text).toContain('Wir von Küchenstudio Weber melden uns in Kürze.');
    expect(own.text).not.toContain('vielen Dank für Ihre Terminanfrage');
    expect(own.text).toContain('Filiale: Hamburg, Musterstraße 1, 20095 Hamburg');
    expect(own.html).toContain('<p>Bitte &#60;b&#62;mitbringen&#60;/b&#62;:<br>Grundriss</p>');
    expect(send('de', { responseTime: { de: 'heute', en: '' } }).text).toContain(
      'melden uns heute.',
    );
    // A German text without a translation makes the whole email German.
    expect(send('en').text).toContain('Wunschtermin: ');
    const translated = send('en', { mail: { ...mail, text: { de: 'Hallo', en: 'See you soon' } } });
    expect(translated.subject).toBe('Your appointment request at Küchenstudio Weber');
    expect(translated.text).toContain('See you soon');
    expect(translated.text).toContain('Preferred time: ');
  });

  it('sends copies with the details, but nothing to acknowledge', () => {
    const mail = copyEmail({ to: 'eva@weber.example', locale: 'de', lead, branch });
    expect(mail.subject).toBe('Kopie: neue Anfrage für Hamburg: Anna Schmidt');
    expect(mail.text).toContain('Telefon: +493012345678');
    expect(mail.text + mail.html).not.toMatch(/ack|href|Anfrage bestätigen/);
  });

  it('tells the customer about booked, moved and cancelled appointments', () => {
    const base = {
      to: 'anna@example.com',
      name: 'Anna Schmidt',
      start: new Date('2027-01-15T13:00:00Z'),
      end: new Date('2027-01-15T14:00:00Z'),
      branch,
      ics: 'BEGIN:VCALENDAR',
    };
    const booked = appointmentEmail({
      ...base,
      kind: 'appointment_scheduled',
      url: 'https://app.example/termin?token=abc',
      locale: 'de',
    });
    expect(booked.subject).toBe('Ihr Termin bei Küchenstudio Weber am 15.01.2027, 14:00–15:00 Uhr');
    expect(booked.attachments?.[0]?.contentType).toBe(
      'text/calendar; charset=utf-8; method=PUBLISH',
    );
    const cancelled = appointmentEmail({
      ...base,
      kind: 'appointment_cancelled',
      url: null,
      locale: 'en',
    });
    expect(cancelled.subject).toBe('Your appointment at Küchenstudio Weber has been cancelled');
    expect(cancelled.attachments?.[0]?.contentType).toBe(
      'text/calendar; charset=utf-8; method=CANCEL',
    );
  });

  it('writes days and times like the country of the branch', () => {
    const us = { ...branch, timeZone: 'America/New_York', country: 'US' };
    const wish = {
      ...lead,
      preferredDate: '2026-12-28',
      timeWindow: null,
      preferredTime: '15:00',
      createdAt: new Date('2026-12-21T09:15:00Z'),
    };
    const staff = staffEmail({
      to: 'lars@weber.example',
      locale: 'en',
      kind: 'new_lead',
      lead: wish,
      branch: us,
      ackUrl,
      escalationMinutes: 15,
    });
    expect(staff.text).toContain('Preferred time: 12/28/2026, 3:00 PM');
    expect(staff.text).toContain('Received: 12/21/2026, 4:15 AM');
    const booked = appointmentEmail({
      kind: 'appointment_scheduled',
      to: 'anna@example.com',
      name: 'Anna Schmidt',
      start: new Date('2026-12-28T20:00:00Z'),
      end: new Date('2026-12-28T21:00:00Z'),
      branch: us,
      ics: '',
      url: null,
      locale: 'en',
    });
    expect(booked.subject).toContain('12/28/2026, 3:00 PM–4:00 PM');
    const window = customerEmail({
      ...standard,
      locale: 'en',
      lead: { ...wish, preferredTime: null, timeWindow: 'afternoon' },
      branch: us,
      ics: null,
    });
    expect(window.text).toContain('Preferred time: 12/28/2026, Afternoon (2:00 PM–5:00 PM)');
  });

  it('calls an exact time a wish that the branch has to confirm', () => {
    const wish = { ...lead, timeWindow: null, preferredTime: '15:00' };
    const mail = (locale: 'de' | 'en') =>
      customerEmail({ ...standard, locale, lead: wish, branch, ics: null }).text;
    expect(mail('de')).toContain('Wunschtermin: 15.01.2027, 15:00 Uhr');
    expect(mail('de')).toContain('Der Termin gilt erst, wenn die Filiale ihn bestätigt.');
    expect(mail('en')).toContain('The appointment is only booked once the branch confirms it.');
    expect(
      customerEmail({ ...standard, locale: 'de', lead, branch, ics: null }).text,
    ).not.toContain('gilt erst');
  });

  it('escapes HTML in user-provided values', () => {
    const mail = customerEmail({
      ...standard,
      locale: 'de',
      lead: { ...lead, name: '<b>Anna</b>' },
      branch,
      ics: null,
    });
    expect(mail.html).toContain('&#60;b&#62;Anna&#60;/b&#62;');
    expect(mail.html).not.toContain('<b>Anna');
  });
});
