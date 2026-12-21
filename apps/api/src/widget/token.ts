import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Form load token: "<issuedAtMs>.<hmac>". It proves when the form was served
 * (time-to-submit check) and that it was served for this form.
 */
export function signFormToken(secret: string, formKey: string, issuedAt = Date.now()): string {
  return `${issuedAt}.${mac(secret, formKey, issuedAt)}`;
}

export type TokenCheck =
  { ok: true; ageMs: number } | { ok: false; reason: 'invalid' | 'too_fast' | 'expired' };

export function checkFormToken(
  secret: string,
  formKey: string,
  token: string,
  limits: { minAgeMs: number; maxAgeMs: number },
  now = Date.now(),
): TokenCheck {
  const [issued, signature] = token.split('.');
  const issuedAt = Number(issued);
  if (!signature || !Number.isSafeInteger(issuedAt)) return { ok: false, reason: 'invalid' };

  const expected = Buffer.from(mac(secret, formKey, issuedAt));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return { ok: false, reason: 'invalid' };
  }

  const ageMs = now - issuedAt;
  // A token from the future means a clock problem or tampering; treat it as invalid.
  if (ageMs < -60_000) return { ok: false, reason: 'invalid' };
  if (ageMs < limits.minAgeMs) return { ok: false, reason: 'too_fast' };
  if (ageMs > limits.maxAgeMs) return { ok: false, reason: 'expired' };
  return { ok: true, ageMs };
}

function mac(secret: string, formKey: string, issuedAt: number): string {
  return createHmac('sha256', secret).update(`form:${formKey}:${issuedAt}`).digest('base64url');
}
