import { describe, expect, it } from 'vitest';

import { truncateIp } from './ip.js';

describe('truncateIp', () => {
  it('zeroes the last IPv4 octet', () => {
    expect(truncateIp('203.0.113.195')).toBe('203.0.113.0');
  });

  it('handles IPv4-mapped IPv6 addresses', () => {
    expect(truncateIp('::ffff:198.51.100.7')).toBe('198.51.100.0');
  });

  it('keeps the first 48 bits of an IPv6 address', () => {
    expect(truncateIp('2001:db8:85a3:8d3:1319:8a2e:370:7348')).toBe('2001:db8:85a3::');
  });

  it('expands compressed IPv6 addresses before truncating', () => {
    expect(truncateIp('2001:db8::1')).toBe('2001:db8:0::');
    expect(truncateIp('::1')).toBe('0:0:0::');
    expect(truncateIp('1::2:3:4:5:6:7')).toBe('1:0:2::');
  });

  it('drops zone ids', () => {
    expect(truncateIp('fe80::1%eth0')).toBe('fe80:0:0::');
  });

  it('returns null for missing or invalid input', () => {
    expect(truncateIp(undefined)).toBeNull();
    expect(truncateIp('')).toBeNull();
    expect(truncateIp('not-an-ip')).toBeNull();
  });
});
