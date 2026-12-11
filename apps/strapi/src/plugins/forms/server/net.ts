/**
 * Webhook calls without server-side request forgery: only public addresses,
 * checked where the connection is made. Pure (Node built-ins only): unit
 * tested in net.test.ts.
 *
 * - `webhookUrlProblem`: what the admin may save (https on port 443, no
 *   credentials, no IP literal or local name of a private network).
 * - `postWebhook`: resolves the host once, refuses the call when any address
 *   is loopback, private, link-local, CGNAT, multicast, reserved or a cloud
 *   metadata address, and connects to the addresses it checked (the lookup
 *   given to the socket: no second resolution an attacker's DNS could
 *   change). Redirects are not followed. Errors are generic texts (no
 *   internal detail in the delivery log).
 *
 * `allowPrivate` (FORMS_WEBHOOK_ALLOW_PRIVATE, or NODE_ENV=development)
 * lifts the address, scheme and port rules: local receivers in development
 * and tests.
 */
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

const blocked = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // CGNAT
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, cloud metadata (169.254.169.254)
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, broadcast
] as const) {
  blocked.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96], // NAT64
  ['64:ff9b:1::', 48],
  ['100::', 64], // discard
  ['2001::', 23], // IETF protocol assignments (Teredo, …)
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4
  ['fc00::', 7], // unique local (fd00::/8, AWS fd00:ec2::254)
  ['fe80::', 10], // link-local
  ['fec0::', 10], // site-local
  ['ff00::', 8], // multicast
] as const) {
  blocked.addSubnet(network, prefix, 'ipv6');
}

/** The IPv4 address inside an IPv4-mapped or -compatible IPv6 address (`::ffff:127.0.0.1`, `::7f00:1`), else null. */
function embeddedIpv4(address: string): string | null {
  let canonical: string;
  try {
    canonical = new URL(`http://[${address}]/`).hostname; // compressed, lower-case, dotted part in hex
  } catch {
    return null;
  }
  const match = /^\[::(?:ffff:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/.exec(canonical);
  if (!match) return null;
  const high = parseInt(match[1], 16);
  const low = parseInt(match[2], 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

/** Whether a resolved address is not on the public internet (unparseable: blocked). */
export function isBlockedAddress(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const family = isIP(bare);
  if (family === 4) return blocked.check(bare, 'ipv4');
  if (family === 6) {
    const inner = embeddedIpv4(bare);
    if (inner) return blocked.check(inner, 'ipv4');
    return blocked.check(bare, 'ipv6');
  }
  return true;
}

/** Host names of the local machine or a private network (never public). */
const LOCAL_NAME = /(^|\.)(localhost|local|internal|intranet|lan|home\.arpa|localdomain)$/i;

export interface WebhookNetwork {
  /** Development and tests: http, any port, private addresses. */
  allowPrivate: boolean;
}

/** What is wrong with a webhook URL (null: fine). */
export function webhookUrlProblem(url: string, network: WebhookNetwork = { allowPrivate: false }): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'is not a URL';
  }
  if (parsed.username || parsed.password) return 'must not carry credentials';
  if (network.allowPrivate) return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? null : 'must be an https URL';
  if (parsed.protocol !== 'https:') return 'must be an https URL';
  if (parsed.port && parsed.port !== '443') return 'must use the https port (443)';
  const host = parsed.hostname.replace(/\.$/, '');
  if (isIP(host.replace(/^\[|\]$/g, '')) ? isBlockedAddress(host) : LOCAL_NAME.test(host) || !host.includes('.')) return 'must point to a public address';
  return null;
}

export class BlockedAddressError extends Error {
  readonly code = 'EBLOCKED';
  constructor() {
    super('The address is not public');
  }
}

/** A socket lookup that resolves once and refuses non-public addresses (unless `allowPrivate`). */
export function publicLookup(network: WebhookNetwork, resolve: typeof dns.lookup = dns.lookup): LookupFunction {
  return ((hostname: string, options: dns.LookupOptions, callback: (error: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void) => {
    resolve(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, '', 0);
      const list = (addresses as unknown as dns.LookupAddress[]) ?? [];
      if (!list.length || (!network.allowPrivate && list.some((entry) => isBlockedAddress(entry.address)))) return callback(new BlockedAddressError(), '', 0);
      if (options.all) return callback(null, list);
      callback(null, list[0].address, list[0].family);
    });
  }) as LookupFunction;
}

/** The delivery log's text for a failed call: never the internal detail (addresses, ports, system messages). */
export function deliveryError(error: unknown): string {
  const code = (error as { code?: string; name?: string })?.code ?? (error as { name?: string })?.name;
  if (error instanceof BlockedAddressError || code === 'EBLOCKED') return 'Refused: the address is not public';
  if (code === 'ABORT_ERR' || code === 'TimeoutError' || code === 'AbortError' || code === 'ETIMEDOUT') return 'No answer in time';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'The host name does not resolve';
  return 'Connection failed';
}

/**
 * POSTs `body` to `url`: the URL checked again, the connection only to
 * public addresses (resolved once), no redirect followed. Resolves the
 * HTTP status; rejects with an error `deliveryError` describes.
 */
export function postWebhook(url: string, headers: Record<string, string>, body: string, options: WebhookNetwork & { timeoutMs: number; resolve?: typeof dns.lookup }): Promise<number> {
  return new Promise((resolve, reject) => {
    if (webhookUrlProblem(url, options)) return reject(new BlockedAddressError());
    const target = new URL(url);
    const literal = target.hostname.replace(/^\[|\]$/g, '');
    if (isIP(literal) && !options.allowPrivate && isBlockedAddress(literal)) return reject(new BlockedAddressError());
    const client = target.protocol === 'https:' ? https : http;
    const request = client.request(
      target,
      {
        method: 'POST',
        headers: { ...headers, 'content-length': String(Buffer.byteLength(body)) },
        lookup: publicLookup(options, options.resolve),
        agent: false,
        signal: AbortSignal.timeout(options.timeoutMs),
      },
      (response) => {
        response.resume();
        response.on('error', () => undefined);
        resolve(response.statusCode ?? 0);
      },
    );
    request.on('error', reject);
    request.end(body);
  });
}
