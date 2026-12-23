import { describe, expect, it, vi } from 'vitest';

import {
  BlockedAddressError,
  createWebhookPost,
  isPublicAddress,
  WebhookTimeoutError,
} from './post.js';

const resolvesTo = (...addresses: string[]) =>
  vi.fn(async () =>
    addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
  );

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '168.63.129.16',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    '::ffff:127.0.0.1',
    '64:ff9b::7f00:1',
    '2002:7f00:1::',
    'not an address',
  ])('refuses %s', (ip) => expect(isPublicAddress(ip)).toBe(false));

  it.each(['93.184.216.34', '172.32.0.1', '2606:4700::1111', '2001:4860:4860::8888'])(
    'accepts %s',
    (ip) => expect(isPublicAddress(ip)).toBe(true),
  );
});

describe('createWebhookPost', () => {
  it('blocks a host that resolves to a private address', async () => {
    const resolve = resolvesTo('10.0.0.5');
    const post = createWebhookPost({ resolve });
    await expect(post('https://hooks.example.com/', '{}', {})).rejects.toThrow(BlockedAddressError);
    expect(resolve).toHaveBeenCalledOnce();
  });

  it('blocks when only one of several addresses is private', async () => {
    const post = createWebhookPost({ resolve: resolvesTo('93.184.216.34', '127.0.0.1') });
    await expect(post('https://hooks.example.com/', '{}', {})).rejects.toThrow(BlockedAddressError);
  });

  // Node does not call `lookup` for these.
  it.each(['https://127.0.0.1/', 'https://[::1]/', 'https://2130706433/', 'https://0x7f.1/'])(
    'blocks an IP literal: %s',
    async (url) => {
      const resolve = resolvesTo('93.184.216.34');
      await expect(createWebhookPost({ resolve })(url, '{}', {})).rejects.toThrow(
        BlockedAddressError,
      );
      expect(resolve).not.toHaveBeenCalled();
    },
  );

  it('gives up after the timeout', async () => {
    const post = createWebhookPost({ resolve: () => new Promise(() => {}), timeoutMs: 50 });
    await expect(post('https://hooks.example.com/', '{}', {})).rejects.toThrow(WebhookTimeoutError);
  });
});
