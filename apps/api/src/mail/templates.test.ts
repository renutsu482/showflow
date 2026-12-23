import { describe, expect, it } from 'vitest';

import {
  formatDateTime,
  invitationEmail,
  passwordResetEmail,
  webhookFailedEmail,
} from './templates.js';

describe('formatDateTime', () => {
  it('uses German format and Europe/Berlin time', () => {
    // 13:30 UTC in winter is 14:30 in Berlin.
    expect(formatDateTime(new Date('2026-12-28T13:30:00Z'), 'de')).toBe('28.12.2026, 14:30');
  });
});

describe('invitationEmail', () => {
  const params = {
    to: 'anna@example.com',
    tenantName: 'Küchenstudio Weber',
    inviterName: 'Jonas Weber',
    url: 'http://localhost:5173/invite?token=abc',
    expiresAt: new Date('2026-12-28T13:30:00Z'),
  };

  it('defaults to German copy', () => {
    const mail = invitationEmail({ ...params, locale: 'de' });
    expect(mail.subject).toBe('Einladung zu Küchenstudio Weber bei Showflow');
    expect(mail.text).toContain(params.url);
    expect(mail.text).toContain('28.12.2026, 14:30');
  });

  it('supports English', () => {
    expect(invitationEmail({ ...params, locale: 'en' }).subject).toBe(
      'Invitation to Küchenstudio Weber on Showflow',
    );
  });

  it('escapes HTML in names', () => {
    const mail = invitationEmail({ ...params, locale: 'de', tenantName: '<b>X</b>' });
    expect(mail.html).not.toContain('<b>X</b>');
  });
});

describe('webhookFailedEmail', () => {
  const params = {
    to: 'jonas@example.com',
    tenantName: 'Küchenstudio Weber',
    webhookName: 'CRM',
    formName: 'Website',
    url: 'http://localhost:5173/settings/forms/1',
  };

  it('names the webhook and the form and links to the form', () => {
    const mail = webhookFailedEmail({ ...params, locale: 'de' });
    expect(mail.subject).toBe('Verknüpfung „CRM“ funktioniert nicht');
    expect(mail.text).toContain('„Website“');
    expect(mail.text).toContain(params.url);
    expect(webhookFailedEmail({ ...params, locale: 'en' }).subject).toBe(
      'Webhook "CRM" is not working',
    );
  });
});

describe('passwordResetEmail', () => {
  it('contains the reset link', () => {
    const mail = passwordResetEmail({
      to: 'a@example.com',
      locale: 'de',
      url: 'http://localhost:5173/reset-password?token=xyz',
      expiresAt: new Date(),
    });
    expect(mail.text).toContain('token=xyz');
  });
});
