import { isIPv4, isIPv6 } from 'node:net';

/**
 * Truncates an IP address for storage (DSGVO data minimisation):
 * IPv4 keeps the first 3 octets, IPv6 keeps the first 48 bits.
 * Returns null for missing or unparseable input.
 */
export function truncateIp(ip: string | undefined | null): string | null {
  if (!ip) return null;

  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  const candidate = mapped?.[1] ?? ip;

  if (isIPv4(candidate)) {
    const octets = candidate.split('.');
    return `${octets[0]}.${octets[1]}.${octets[2]}.0`;
  }

  if (isIPv6(candidate)) {
    const groups = expandIPv6(candidate);
    if (!groups) return null;
    // First 3 groups = 48 bits; the remaining 80 bits are zeroed.
    return `${groups.slice(0, 3).join(':')}::`;
  }

  return null;
}

/** Expands a valid IPv6 address into its 16-bit groups (embedded IPv4 counts as two). */
function expandIPv6(ip: string): string[] | null {
  // Zone ids (fe80::1%eth0) are not relevant for storage.
  const address = ip.split('%')[0] ?? '';
  const parts = address.split('::');
  const toGroups = (part: string | undefined): string[] =>
    part ? part.split(':').flatMap((g) => (g.includes('.') ? ['0', '0'] : [g])) : [];

  const head = toGroups(parts[0]);
  const tail = toGroups(parts[1]);
  const missing = 8 - head.length - tail.length;
  if (parts.length === 1 && missing !== 0) return null;
  if (missing < 0) return null;

  return [...head, ...Array<string>(missing).fill('0'), ...tail].map((g) =>
    parseInt(g, 16).toString(16),
  );
}
