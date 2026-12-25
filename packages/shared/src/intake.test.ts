import { describe, expect, it } from 'vitest';

import {
  formBodySchema,
  leadIntakeBodySchema,
  normalizeOrigin,
  staffLeadBodySchema,
} from './intake.js';

describe('normalizeOrigin', () => {
  it.each([
    ['www.kuechenstudio-weber.example', 'https://www.kuechenstudio-weber.example'],
    ['https://kuechenstudio-weber.example/kontakt?x=1', 'https://kuechenstudio-weber.example'],
    ['HTTP://LOCALHOST:5174/', 'http://localhost:5174'],
    ['  https://shop.example:8443 ', 'https://shop.example:8443'],
  ])('%s', (input, origin) => {
    expect(normalizeOrigin(input)).toBe(origin);
  });

  it.each(['', 'javascript:alert(1)', 'ftp://example.com', 'https://user:pw@example.com'])(
    'rejects %s',
    (input) => {
      expect(normalizeOrigin(input)).toBeNull();
    },
  );
});

describe('formBodySchema', () => {
  it('normalises and de-duplicates allowed domains', () => {
    const form = formBodySchema.parse({
      name: 'Website',
      privacyPolicyUrl: 'https://kuechenstudio-weber.example/datenschutz',
      allowedOrigins: ['kuechenstudio-weber.example', 'https://kuechenstudio-weber.example/', ''],
    });
    expect(form.allowedOrigins).toEqual(['https://kuechenstudio-weber.example']);
    expect(form.fields.map((f) => f.id)).toEqual([
      'locationId',
      'preferredDate',
      'interest',
      'name',
      'email',
      'phone',
    ]);
    expect(form.accentColor).toBe('#1E5A47');
  });

  it('rejects an invalid domain and a non-http privacy URL', () => {
    expect(
      formBodySchema.safeParse({
        name: 'Website',
        privacyPolicyUrl: 'https://kuechenstudio-weber.example/datenschutz',
        allowedOrigins: ['not a domain'],
      }).success,
    ).toBe(false);
    expect(
      formBodySchema.safeParse({ name: 'Website', privacyPolicyUrl: 'javascript:alert(1)' })
        .success,
    ).toBe(false);
  });
});

describe('leadIntakeBodySchema', () => {
  const id = '6f1c2d3e-4b5a-4c6d-8e7f-0a1b2c3d4e5f';
  const valid = {
    token: 't',
    parentOrigin: 'https://kuechenstudio-weber.example',
    locationId: id,
    name: ' Anna Schmidt ',
    email: 'Anna.Schmidt@Example.com',
    phone: '040 123456-78',
    consents: { privacy: true },
    consentTextIds: { privacy: id, marketing: id, sms: id },
  };

  it('accepts a minimal request and fills defaults', () => {
    const body = leadIntakeBodySchema.parse(valid);
    expect(body).toMatchObject({
      name: 'Anna Schmidt',
      email: 'anna.schmidt@example.com',
      website: '',
      locale: 'de',
      preferredDate: null,
      timeWindow: null,
      interest: null,
      consents: { privacy: true, marketing: false, sms: false },
    });
    expect(body.attribution.gclid).toBeNull();
  });

  it('requires privacy consent', () => {
    expect(leadIntakeBodySchema.safeParse({ ...valid, consents: { privacy: false } }).success).toBe(
      false,
    );
  });

  it('trims and caps attribution values', () => {
    const body = leadIntakeBodySchema.parse({
      ...valid,
      attribution: { utmSource: '  Google ', landingPage: `https://x.example/${'a'.repeat(3000)}` },
    });
    expect(body.attribution.utmSource).toBe('Google');
    expect(body.attribution.landingPage).toHaveLength(2000);
  });

  it('drops characters the database cannot store', () => {
    const parsed = leadIntakeBodySchema.parse({
      ...valid,
      name: 'Anna\0 Schmidt \ud83c',
      interest: 'K\0üche 🍂',
    });
    expect(parsed).toMatchObject({ name: 'Anna Schmidt', interest: 'Küche 🍂' });
    expect(leadIntakeBodySchema.safeParse({ ...valid, name: '\0' }).success).toBe(false);
  });

  it('rejects letters in the phone number and malformed dates', () => {
    expect(leadIntakeBodySchema.safeParse({ ...valid, phone: 'call me' }).success).toBe(false);
    expect(leadIntakeBodySchema.safeParse({ ...valid, preferredDate: '21.12.2026' }).success).toBe(
      false,
    );
  });
});

describe('staffLeadBodySchema', () => {
  const base = {
    locationId: '2f1c2b1e-6a0e-4c7e-9a3e-0b6f1f0a2b3c',
    name: 'Eva Kurz',
    source: 'phone',
  };

  it('needs a phone number or an email address', () => {
    const none = staffLeadBodySchema.safeParse({ ...base, email: ' ', phone: '' });
    expect(none.error?.issues.map((i) => i.path)).toEqual([['phone']]);
    expect(staffLeadBodySchema.safeParse(base).success).toBe(false);
    expect(staffLeadBodySchema.parse({ ...base, phone: '040 123456' })).toEqual({
      ...base,
      email: '',
      phone: '040 123456',
      interest: null,
      note: null,
    });
    expect(staffLeadBodySchema.parse({ ...base, email: ' Eva@Example.com ' })).toMatchObject({
      email: 'eva@example.com',
      phone: '',
    });
  });

  it('refuses bad values and unknown sources', () => {
    for (const bad of [
      { email: 'eva' },
      { phone: 'abc' },
      { name: ' ' },
      { source: 'widget' },
      { note: 'x'.repeat(5001) },
    ]) {
      expect(staffLeadBodySchema.safeParse({ ...base, phone: '040 123456', ...bad }).success).toBe(
        false,
      );
    }
    expect(
      staffLeadBodySchema.parse({ ...base, phone: '040 123456', note: ' a\u0000 ', interest: '' }),
    ).toMatchObject({ note: 'a', interest: null });
  });
});
