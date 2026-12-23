import { createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { signature, webhookSecret } from './sign.js';

const KEY = 'k'.repeat(32);
const ID = '11111111-1111-4111-8111-111111111111';

describe('webhook signatures', () => {
  it('signs timestamp and body', () => {
    const expected = createHmac('sha256', 'whsec_test').update('1700000000.{"a":1}').digest('hex');
    expect(signature('whsec_test', 1_700_000_000, '{"a":1}')).toBe(`t=1700000000,v1=${expected}`);
  });

  it('gives every webhook its own stable secret, and another one after rotation', () => {
    const secret = webhookSecret(KEY, ID, 1);
    expect(secret).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
    expect(webhookSecret(KEY, ID, 1)).toBe(secret);
    expect(webhookSecret(KEY, ID, 2)).not.toBe(secret);
    expect(webhookSecret(KEY, ID.replace(/^1/, '2'), 1)).not.toBe(secret);
    expect(webhookSecret('x'.repeat(32), ID, 1)).not.toBe(secret);
  });
});
