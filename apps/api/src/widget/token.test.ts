import { describe, expect, it } from 'vitest';

import { checkFormToken, renewFormToken, signFormToken } from './token.js';

const secret = 's'.repeat(32);
const limits = { minAgeMs: 3_000, maxAgeMs: 24 * 3_600_000 };
const now = 1_800_000_000_000;

describe('form token', () => {
  it('accepts a token within the time limits', () => {
    const token = signFormToken(secret, 'form-a', now - 10_000);
    expect(checkFormToken(secret, 'form-a', token, limits, now)).toEqual({
      ok: true,
      ageMs: 10_000,
    });
  });

  it('flags fast and expired submissions', () => {
    expect(
      checkFormToken(secret, 'form-a', signFormToken(secret, 'form-a', now - 1_000), limits, now),
    ).toEqual({
      ok: false,
      reason: 'too_fast',
    });
    expect(
      checkFormToken(
        secret,
        'form-a',
        signFormToken(secret, 'form-a', now - 25 * 3_600_000),
        limits,
        now,
      ),
    ).toEqual({ ok: false, reason: 'expired' });
  });

  it('renews an expired token so that it can be used at once', () => {
    const renewed = (old: unknown) =>
      checkFormToken(
        secret,
        'form-a',
        renewFormToken(secret, 'form-a', old, limits, now),
        limits,
        now,
      );
    const expired = signFormToken(secret, 'form-a', now - 25 * 3_600_000);
    expect(renewed(expired).ok).toBe(true);
    // Nothing else skips the minimum fill time.
    const tooFast = { ok: false, reason: 'too_fast' };
    expect(renewed(undefined)).toEqual(tooFast);
    expect(renewed('garbage')).toEqual(tooFast);
    expect(renewed(signFormToken(secret, 'form-b', now - 25 * 3_600_000))).toEqual(tooFast);
    expect(renewed(signFormToken(secret, 'form-a', now - 1_000))).toEqual(tooFast);
  });

  it('rejects tokens of another form, secret or a changed time', () => {
    const token = signFormToken(secret, 'form-a', now - 10_000);
    expect(checkFormToken(secret, 'form-b', token, limits, now).ok).toBe(false);
    expect(checkFormToken('t'.repeat(32), 'form-a', token, limits, now).ok).toBe(false);
    const [, sig] = token.split('.');
    expect(checkFormToken(secret, 'form-a', `${now - 60_000}.${sig}`, limits, now)).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(checkFormToken(secret, 'form-a', 'garbage', limits, now).ok).toBe(false);
  });
});
