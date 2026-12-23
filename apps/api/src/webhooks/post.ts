/**
 * Outgoing webhook requests. The address comes from a customer, so it must never reach our
 * own network: every address is checked at the moment of connecting, redirects are not
 * followed and the answer's body is thrown away.
 */
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

export class BlockedAddressError extends Error {}
export class WebhookTimeoutError extends Error {}

export type WebhookPost = (
  url: string,
  body: string,
  headers: Record<string, string>,
) => Promise<{ status: number }>;

type Resolve = (
  hostname: string,
  options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

const blockedV4 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  // Internal platform address of Azure.
  ['168.63.129.16', 32],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blockedV4.addSubnet(net, prefix);
}

// IPv6 the other way round: only global unicast is allowed, without the ranges in it that
// are reserved or carry an IPv4 address (Teredo, 6to4).
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const blockedV6 = new BlockList();
blockedV6.addSubnet('2001::', 23, 'ipv6');
blockedV6.addSubnet('2001:db8::', 32, 'ipv6');
blockedV6.addSubnet('2002::', 16, 'ipv6');
blockedV6.addSubnet('3fff::', 20, 'ipv6');

export function isPublicAddress(ip: string): boolean {
  switch (isIP(ip)) {
    case 4:
      return !blockedV4.check(ip);
    case 6:
      return globalV6.check(ip, 'ipv6') && !blockedV6.check(ip, 'ipv6');
    default:
      return false;
  }
}

export function createWebhookPost(
  options: { resolve?: Resolve; timeoutMs?: number } = {},
): WebhookPost {
  const resolve: Resolve = options.resolve ?? lookup;
  const timeoutMs = options.timeoutMs ?? 10_000;

  /** The connection uses exactly the addresses checked here. */
  const checkedLookup: LookupFunction = (hostname, { all }, callback) => {
    resolve(hostname, { all: true }).then(
      (addresses) => {
        const [first] = addresses;
        if (!first || !addresses.every((a) => isPublicAddress(a.address))) {
          callback(new BlockedAddressError('Address is not public'), '');
        } else if (all) {
          callback(null, addresses);
        } else {
          callback(null, first.address, first.family);
        }
      },
      (err: NodeJS.ErrnoException) => callback(err, ''),
    );
  };

  return async (url, body, headers) => {
    // Node connects to literal addresses without a lookup.
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) && !isPublicAddress(host)) {
      throw new BlockedAddressError('Address is not public');
    }
    const signal = AbortSignal.timeout(timeoutMs);
    return new Promise((done, fail) => {
      const req = request(
        url,
        { method: 'POST', headers, lookup: checkedLookup, agent: false, signal },
        (res) => {
          res.on('error', () => undefined);
          res.destroy();
          done({ status: res.statusCode ?? 0 });
        },
      );
      req.on('error', (err) =>
        fail(signal.aborted ? new WebhookTimeoutError('No answer in time') : err),
      );
      req.end(body);
    });
  };
}
