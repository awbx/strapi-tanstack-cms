/**
 * A fake OpenID Connect provider on 127.0.0.1, no network: discovery
 * documents for a Google-like, a Microsoft-like (single tenant and
 * `organizations`) and a generic issuer, a JWKS with an RSA key, and a token
 * endpoint that behaves like a real one (single-use codes bound to
 * client_id, redirect_uri and the PKCE challenge; client secret checked,
 * basic or post). The authorization step is skipped: `approve(url, claims)`
 * plays the user consenting and returns the code the provider would send
 * back. ID tokens can be tampered with per code (`token` overrides).
 */
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export const MS_TENANT = '11111111-2222-3333-4444-555555555555';
export const OTHER_TENANT = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
export const CONSUMERS_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

export const CLIENTS = {
  'google-client': { secret: 'google-secret', issuer: 'google' },
  'ms-client': { secret: 'ms-secret', issuer: 'ms-single' },
  'msorgs-client': { secret: 'msorgs-secret', issuer: 'ms-orgs' },
  'oidc-client': { secret: 'oidc-secret', issuer: 'generic' },
} as const;

type Claims = Record<string, unknown>;

export interface TokenOverrides {
  /** Header fields (alg, kid). `alg: 'none'` sends an unsigned token. */
  header?: Record<string, unknown>;
  /** Sign with a key the JWKS does not have. */
  foreignKey?: boolean;
  /** Sign with HMAC (the client secret), as a forged token would. */
  hmac?: boolean;
}

interface CodeEntry {
  clientId: string;
  redirectUri: string;
  challenge: string;
  claims: Claims;
  overrides: TokenOverrides;
}

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

export async function startMockOidc() {
  const key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const foreign = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...(key.publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'k1', use: 'sig', alg: 'RS256' };
  const codes = new Map<string, CodeEntry>();
  const stats = { jwksFetches: 0, tokenRequests: 0 };
  let base = '';

  const issuers = () => ({
    google: `${base}/google`,
    'ms-single': `${base}/ms/${MS_TENANT}/v2.0`,
    'ms-orgs': `${base}/ms/{tenantid}/v2.0`,
    generic: `${base}/generic`,
  });

  const discovery = (issuer: string) => ({
    issuer,
    authorization_endpoint: `${base}/authorize`,
    token_endpoint: `${base}/token`,
    jwks_uri: `${base}/keys`,
    response_types_supported: ['code'],
    code_challenge_methods_supported: ['S256'],
    id_token_signing_alg_values_supported: ['RS256'],
  });

  function sign(claims: Claims, overrides: TokenOverrides, secret: string) {
    const header = { alg: 'RS256', kid: 'k1', typ: 'JWT', ...overrides.header };
    const input = `${b64(header)}.${b64(claims)}`;
    if (header.alg === 'none') return `${input}.`;
    if (overrides.hmac) return `${input}.${crypto.createHmac('sha256', secret).update(input).digest('base64url')}`;
    const signature = crypto.sign('sha256', Buffer.from(input), overrides.foreignKey ? foreign.privateKey : key.privateKey);
    return `${input}.${signature.toString('base64url')}`;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', base);
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
      res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body));

    const wellKnown = url.pathname.match(/^(.*)\/\.well-known\/openid-configuration$/);
    if (wellKnown) {
      const path = wellKnown[1];
      if (path === '/google') return json(200, discovery(issuers().google));
      if (path === '/generic') return json(200, discovery(issuers().generic));
      if (path === `/ms/${MS_TENANT}/v2.0`) return json(200, discovery(issuers()['ms-single']));
      if (path === '/ms/organizations/v2.0') return json(200, discovery(issuers()['ms-orgs']));
      return json(404, {});
    }
    if (url.pathname === '/keys') {
      stats.jwksFetches += 1;
      return json(200, { keys: [jwk] }, { 'cache-control': 'public, max-age=3600' });
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      stats.tokenRequests += 1;
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const form = new URLSearchParams(raw);
      let clientId = form.get('client_id') ?? '';
      let secret = form.get('client_secret');
      const basic = /^Basic (.+)$/.exec(req.headers.authorization ?? '');
      if (basic) {
        const [id, pass] = Buffer.from(basic[1]!, 'base64').toString().split(':').map(decodeURIComponent);
        clientId = id ?? '';
        secret = pass ?? null;
      }
      const client = CLIENTS[clientId as keyof typeof CLIENTS];
      if (!client || client.secret !== secret) return json(401, { error: 'invalid_client' });
      const code = form.get('code') ?? '';
      const entry = codes.get(code);
      codes.delete(code); // single use, as real providers
      const verifier = form.get('code_verifier') ?? '';
      const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
      if (!entry || entry.clientId !== clientId || entry.redirectUri !== form.get('redirect_uri') || entry.challenge !== challenge) {
        return json(400, { error: 'invalid_grant' });
      }
      return json(200, { access_token: crypto.randomUUID(), token_type: 'Bearer', id_token: sign(entry.claims, entry.overrides, client.secret) });
    }
    res.writeHead(404).end();
  });
  const port = await new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
  base = `http://127.0.0.1:${port}`;

  return {
    url: base,
    stats,
    issuers,
    /**
     * The user consents at `authorizeUrl` (Strapi's): a code for an ID token
     * with the standard claims for that client (issuer, audience, nonce,
     * times), `claims` on top (which may override any of them).
     */
    approve(authorizeUrl: string, claims: Claims, overrides: TokenOverrides & { challenge?: string } = {}) {
      const params = new URL(authorizeUrl).searchParams;
      const clientId = params.get('client_id')!;
      const client = CLIENTS[clientId as keyof typeof CLIENTS];
      const now = Math.floor(Date.now() / 1000);
      const tid = typeof claims.tid === 'string' ? claims.tid : MS_TENANT;
      const iss = client.issuer === 'ms-orgs' ? issuers()['ms-orgs'].replace('{tenantid}', tid) : issuers()[client.issuer];
      const code = crypto.randomUUID();
      codes.set(code, {
        clientId,
        redirectUri: params.get('redirect_uri')!,
        challenge: overrides.challenge ?? params.get('code_challenge')!,
        claims: {
          iss,
          aud: clientId,
          iat: now,
          exp: now + 300,
          nonce: params.get('nonce'),
          ...(client.issuer.startsWith('ms') && { tid }),
          ...claims,
        },
        overrides,
      });
      return code;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
