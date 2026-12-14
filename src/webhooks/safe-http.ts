import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { BadRequestException } from '@nestjs/common';

/**
 * Outbound HTTP for customer-supplied URLs (webhooks). The danger is server-side
 * request forgery: a URL that points at cloud metadata, localhost or the internal
 * network. Defences, in depth:
 *   1. https only, no credentials in the URL, standard ports only;
 *   2. the host must not be (or resolve to) a private, loopback, link-local or
 *      otherwise non-public address, checked when the webhook is saved;
 *   3. checked AGAIN at connection time inside a custom `lookup`, on the exact
 *      address that will be connected to, so DNS changes after saving (rebinding)
 *      cannot redirect traffic inward;
 *   4. redirects are never followed, responses are never read, requests time out.
 * WEBHOOKS_ALLOW_PRIVATE_NETWORKS=true lifts 1-3 for local development and tests only.
 */
export const allowPrivateNetworks = () => process.env.WEBHOOKS_ALLOW_PRIVATE_NETWORKS === 'true';

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((a, o) => a * 256 + Number(o), 0);
}
const V4_BLOCKS: Array<[string, number]> = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

/** Expands an IPv6 literal into eight 16-bit groups (null if malformed). */
function expandIPv6(ip: string): number[] | null {
  let addr = ip.toLowerCase().replace(/%.*$/, '');
  const dotted = addr.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const o = dotted[1].split('.').map(Number);
    addr = addr.slice(0, -dotted[1].length) + ((o[0] << 8) | o[1]).toString(16) + ':' + ((o[2] << 8) | o[3]).toString(16);
  }
  const halves = addr.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = 8 - head.length - tail.length;
  if (fill < 0 || (halves.length === 1 && fill !== 0)) return null;
  const groups = [...head, ...Array(halves.length === 2 ? fill : 0).fill('0'), ...tail].map((h) => parseInt(h || '0', 16));
  return groups.length === 8 && groups.every((x) => Number.isInteger(x) && x >= 0 && x <= 0xffff) ? groups : null;
}

/** True for any address that is not an ordinary public unicast address. */
export function isPrivateAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const n = ipv4ToInt(ip);
    return V4_BLOCKS.some(([base, bits]) => {
      const size = 2 ** (32 - bits);
      const start = ipv4ToInt(base);
      return n >= start && n < start + size;
    });
  }
  if (family === 6) {
    const g = expandIPv6(ip);
    if (!g) return true;
    // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible (::a.b.c.d): judge the embedded IPv4 address
    const zeros5 = g.slice(0, 5).every((x) => x === 0);
    if (zeros5 && (g[5] === 0xffff || g[5] === 0)) {
      const v4 = `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
      if (g[5] === 0xffff || g[6] !== 0 || g[7] > 1) return isPrivateAddress(v4);
    }
    if (g.every((x) => x === 0) || (g.slice(0, 7).every((x) => x === 0) && g[7] === 1)) return true; // :: and ::1
    if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
    if ((g[0] & 0xff00) === 0xff00) return true; // multicast
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
    if (g[0] === 0x0064 && g[1] === 0xff9b) return true; // NAT64
    if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // discard-only
    return false;
  }
  return true; // not an IP at all: treat as unsafe
}

/** Syntax and address checks for a URL a user wants to be called. */
export async function assertWebhookUrl(raw: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new BadRequestException('Enter a valid URL');
  }
  const priv = allowPrivateNetworks();
  if (u.protocol !== 'https:' && !(priv && u.protocol === 'http:')) throw new BadRequestException('Webhook URLs must use https');
  if (u.username || u.password) throw new BadRequestException('Webhook URLs cannot contain credentials');
  if (!priv && u.port && !['443', '8443'].includes(u.port)) throw new BadRequestException('Webhook URLs must use port 443 or 8443');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!host) throw new BadRequestException('Enter a valid URL');
  if (priv) return u;
  if (host.toLowerCase() === 'localhost' || host.toLowerCase().endsWith('.localhost') || host.toLowerCase().endsWith('.internal') || host.toLowerCase().endsWith('.local')) {
    throw new BadRequestException('That address is not reachable from the public internet');
  }
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new BadRequestException('That address is not reachable from the public internet');
    return u;
  }
  let addrs: dns.LookupAddress[];
  try {
    addrs = await dns.promises.lookup(host, { all: true });
  } catch {
    throw new BadRequestException('That host name could not be resolved');
  }
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) {
    throw new BadRequestException('That address is not reachable from the public internet');
  }
  return u;
}

export interface PostResult {
  status: number;
  durationMs: number;
}

/** POST a JSON body; resolves with the status, rejects on network error or timeout. */
export function postJson(url: string, body: string, headers: Record<string, string>, timeoutMs = 8000): Promise<PostResult> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const priv = allowPrivateNetworks();
    const lib = u.protocol === 'http:' ? http : https;
    const started = Date.now();
    const req = lib.request(
      {
        protocol: u.protocol,
        hostname: u.hostname.replace(/^\[|\]$/g, ''),
        port: u.port || undefined,
        path: `${u.pathname}${u.search}`,
        method: 'POST',
        headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
        timeout: timeoutMs,
        agent: false,
        // Runs for the connection actually being made, so it also covers rebinding.
        lookup: (hostname, options, cb) => {
          dns.lookup(hostname, { all: true, family: options.family }, (err, addrs) => {
            if (err) return (cb as any)(err);
            if (!priv && addrs.some((a) => isPrivateAddress(a.address))) {
              return (cb as any)(new Error('Blocked: address is not public'));
            }
            if ((options as any).all) return (cb as any)(null, addrs);
            return (cb as any)(null, addrs[0].address, addrs[0].family);
          });
        },
      },
      (res) => {
        res.resume(); // never read the response body
        res.destroy();
        resolve({ status: res.statusCode ?? 0, durationMs: Date.now() - started });
      },
    );
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    req.on('error', reject);
    // A literal IP skips `lookup`, so check it here as well
    const lit = u.hostname.replace(/^\[|\]$/g, '');
    if (!priv && net.isIP(lit) && isPrivateAddress(lit)) {
      req.destroy(new Error('Blocked: address is not public'));
      return;
    }
    req.end(body);
  });
}
