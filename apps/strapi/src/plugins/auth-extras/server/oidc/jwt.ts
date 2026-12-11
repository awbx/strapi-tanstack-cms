/**
 * ID token verification with node:crypto, no JWT library: the signature
 * against the provider's JSON Web Key Set (cached, refreshed when a token
 * names a key the cache does not have: key rotation), then the claims.
 *
 * Only asymmetric algorithms: `none` and the HMAC family (`HS*`, which would
 * let anyone holding the client secret mint tokens) are refused, so is a key
 * whose type or declared `alg` does not match the token's header.
 */
import crypto from 'crypto';

export type JsonObject = Record<string, unknown>;

/** Why an OpenID Connect step failed: `reason` is for logs and tests, never shown to users. */
export class OidcError extends Error {
  constructor(
    public readonly reason: string,
    message: string = reason,
  ) {
    super(message);
    this.name = 'OidcError';
  }
}

interface Algorithm {
  hash: string;
  kty: 'RSA' | 'EC';
  pss?: boolean;
  crv?: string;
}

const ALGORITHMS: Record<string, Algorithm> = {
  RS256: { hash: 'sha256', kty: 'RSA' },
  RS384: { hash: 'sha384', kty: 'RSA' },
  RS512: { hash: 'sha512', kty: 'RSA' },
  PS256: { hash: 'sha256', kty: 'RSA', pss: true },
  PS384: { hash: 'sha384', kty: 'RSA', pss: true },
  PS512: { hash: 'sha512', kty: 'RSA', pss: true },
  ES256: { hash: 'sha256', kty: 'EC', crv: 'P-256' },
  ES384: { hash: 'sha384', kty: 'EC', crv: 'P-384' },
  ES512: { hash: 'sha512', kty: 'EC', crv: 'P-521' },
};

export interface Jwk extends JsonObject {
  kty: string;
  kid?: string;
  use?: string;
  alg?: string;
}

export interface DecodedJwt {
  header: JsonObject & { alg?: string; kid?: string; typ?: string };
  payload: JsonObject;
  signingInput: string;
  signature: Buffer;
}

const decodeJson = (part: string, what: string): JsonObject => {
  try {
    const value = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value as JsonObject;
  } catch {
    throw new OidcError('malformed_token', `The ID token's ${what} is not a JSON object`);
  }
};

export function decodeJwt(token: string): DecodedJwt {
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]*$/.test(part))) {
    throw new OidcError('malformed_token', 'The ID token is not a compact JWS');
  }
  const [header, payload, signature] = parts as [string, string, string];
  return {
    header: decodeJson(header, 'header'),
    payload: decodeJson(payload, 'payload'),
    signingInput: `${header}.${payload}`,
    signature: Buffer.from(signature, 'base64url'),
  };
}

/** Checks the signature with `jwk`. Throws on a refused algorithm or a key that does not fit it. */
export function verifySignature(jwt: DecodedJwt, jwk: Jwk): boolean {
  const alg = String(jwt.header.alg ?? '');
  const algorithm = ALGORITHMS[alg];
  if (!algorithm) throw new OidcError('unsupported_alg', `ID token algorithm "${alg}" is not accepted`);
  if (jwk.kty !== algorithm.kty) throw new OidcError('key_mismatch', `Key type ${jwk.kty} cannot verify ${alg}`);
  if (jwk.alg && jwk.alg !== alg) throw new OidcError('key_mismatch', `Key is for ${jwk.alg}, not ${alg}`);
  if (jwk.use && jwk.use !== 'sig') throw new OidcError('key_mismatch', 'Key is not a signing key');
  if (algorithm.crv && jwk.crv !== algorithm.crv) throw new OidcError('key_mismatch', `Key curve is not ${algorithm.crv}`);

  let key: crypto.KeyObject;
  try {
    key = crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: 'jwk' });
  } catch {
    throw new OidcError('bad_key', 'The provider published a key that cannot be read');
  }
  const data = Buffer.from(jwt.signingInput);
  if (algorithm.kty === 'EC') {
    return crypto.verify(algorithm.hash, data, { key, dsaEncoding: 'ieee-p1363' }, jwt.signature);
  }
  if (algorithm.pss) {
    return crypto.verify(
      algorithm.hash,
      data,
      { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST },
      jwt.signature,
    );
  }
  return crypto.verify(algorithm.hash, data, key, jwt.signature);
}

export type Fetch = typeof fetch;

export interface JsonFetcherOptions {
  fetch?: Fetch;
  /** Refuse plain http (production). */
  requireHttps?: boolean;
  timeoutMs?: number;
}

/** GET (or POST) for JSON with a timeout; `http:` refused when `requireHttps`. */
export function jsonFetcher({ fetch: fetcher = globalThis.fetch, requireHttps = false, timeoutMs = 10_000 }: JsonFetcherOptions = {}) {
  return async function fetchJson(url: string, init: RequestInit = {}): Promise<{ status: number; body: JsonObject; headers: Headers }> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new OidcError('bad_url', `Not a URL: ${url}`);
    }
    if (parsed.protocol !== 'https:' && (requireHttps || parsed.protocol !== 'http:')) {
      throw new OidcError('insecure_url', `Refusing ${parsed.protocol} URL ${parsed.origin}: providers must use https`);
    }
    let response: Response;
    try {
      response = await fetcher(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: 'application/json', ...(init.headers as Record<string, string> | undefined) },
      });
    } catch (error) {
      throw new OidcError('provider_unreachable', `${parsed.origin} did not answer: ${(error as Error).message}`);
    }
    const text = await response.text();
    let body: JsonObject = {};
    try {
      const value = text ? JSON.parse(text) : {};
      if (value && typeof value === 'object' && !Array.isArray(value)) body = value as JsonObject;
    } catch {
      body = {};
    }
    return { status: response.status, body, headers: response.headers };
  };
}

export type FetchJson = ReturnType<typeof jsonFetcher>;

/** Seconds from `Cache-Control: max-age`, clamped to [min, max]; `fallback` without one. */
export function maxAgeOf(headers: Headers, fallback: number, min = 300, max = 24 * 3600) {
  const match = /max-age=(\d+)/i.exec(headers.get('cache-control') ?? '');
  const seconds = match ? Number(match[1]) : fallback;
  return Math.min(Math.max(seconds, min), max);
}

/**
 * The provider's signing keys, by JWKS URL. Kept for the response's max-age
 * (5 minutes to a day); a token naming an unknown `kid` refetches the set at
 * most once per `refetchInterval` (a rotation is picked up, a flood of forged
 * kids does not hammer the provider).
 */
export function createJwksCache({ fetchJson, now = () => Date.now(), refetchInterval = 30_000 }: { fetchJson: FetchJson; now?: () => number; refetchInterval?: number }) {
  const sets = new Map<string, { keys: Jwk[]; expiresAt: number; fetchedAt: number }>();
  const pending = new Map<string, Promise<Jwk[]>>();

  async function load(uri: string): Promise<Jwk[]> {
    const running = pending.get(uri);
    if (running) return running;
    const promise = (async () => {
      const { status, body, headers } = await fetchJson(uri);
      if (status !== 200 || !Array.isArray(body.keys)) throw new OidcError('jwks_unavailable', `JWKS ${uri} answered ${status}`);
      const keys = (body.keys as unknown[]).filter((key): key is Jwk => !!key && typeof key === 'object' && typeof (key as Jwk).kty === 'string');
      const at = now();
      sets.set(uri, { keys, fetchedAt: at, expiresAt: at + maxAgeOf(headers, 3600) * 1000 });
      return keys;
    })().finally(() => pending.delete(uri));
    pending.set(uri, promise);
    return promise;
  }

  return {
    /** The key for a token header (`kid`, else the only key of the right type). */
    async keyFor(uri: string, header: DecodedJwt['header']): Promise<Jwk> {
      const pick = (keys: Jwk[]) => {
        const alg = ALGORITHMS[String(header.alg ?? '')];
        const candidates = keys.filter((key) => (!key.use || key.use === 'sig') && (!alg || key.kty === alg.kty));
        if (header.kid !== undefined) return candidates.find((key) => key.kid === header.kid);
        return candidates.length === 1 ? candidates[0] : undefined;
      };
      const cached = sets.get(uri);
      let keys = cached && cached.expiresAt > now() ? cached.keys : await load(uri);
      let key = pick(keys);
      const fetchedAt = sets.get(uri)?.fetchedAt ?? 0;
      if (!key && now() - fetchedAt >= refetchInterval) {
        keys = await load(uri);
        key = pick(keys);
      }
      if (!key) throw new OidcError('unknown_key', `No signing key "${String(header.kid ?? '')}" in the provider's JWKS`);
      return key;
    },
    clear: () => sets.clear(),
  };
}

export type JwksCache = ReturnType<typeof createJwksCache>;

export interface ClaimRules {
  /** Accepted `iss` values, or a function of the claims (Microsoft multi-tenant: `.../{tid}/v2.0`). */
  issuer: string | string[] | ((claims: JsonObject) => boolean);
  audience: string;
  nonce: string;
  /** Seconds of clock skew allowed on `exp`, `nbf`, `iat`. */
  clockTolerance?: number;
  /** Refuse tokens issued longer ago than this (seconds). */
  maxAge?: number;
  now?: number;
}

/** The standard ID token claims (OpenID Connect Core 3.1.3.7). Returns the payload. */
export function checkClaims(payload: JsonObject, rules: ClaimRules): JsonObject {
  const now = Math.floor((rules.now ?? Date.now()) / 1000);
  const skew = rules.clockTolerance ?? 60;
  const iss = payload.iss;
  const issuerOk =
    typeof iss === 'string' &&
    (typeof rules.issuer === 'function'
      ? rules.issuer(payload)
      : (Array.isArray(rules.issuer) ? rules.issuer : [rules.issuer]).includes(iss));
  if (!issuerOk) throw new OidcError('wrong_issuer', `ID token issuer "${String(iss)}" is not the provider's`);

  const aud = payload.aud;
  const audiences = Array.isArray(aud) ? aud : [aud];
  if (!audiences.includes(rules.audience)) throw new OidcError('wrong_audience', 'ID token is not for this client');
  // Several audiences: the authorized party must be this client.
  if ((audiences.length > 1 || payload.azp !== undefined) && payload.azp !== rules.audience) {
    throw new OidcError('wrong_audience', 'ID token authorized party is not this client');
  }

  if (typeof payload.exp !== 'number') throw new OidcError('expired', 'ID token has no expiry');
  if (payload.exp + skew <= now) throw new OidcError('expired', 'ID token has expired');
  if (typeof payload.nbf === 'number' && payload.nbf - skew > now) throw new OidcError('not_yet_valid', 'ID token is not valid yet');
  if (typeof payload.iat !== 'number') throw new OidcError('malformed_token', 'ID token has no issue time');
  if (payload.iat - skew > now) throw new OidcError('not_yet_valid', 'ID token is issued in the future');
  if (rules.maxAge !== undefined && now - payload.iat > rules.maxAge + skew) {
    throw new OidcError('expired', 'ID token was issued too long ago');
  }

  if (typeof payload.nonce !== 'string' || !safeEqual(payload.nonce, rules.nonce)) {
    throw new OidcError('nonce_mismatch', 'ID token nonce does not match the sign-in');
  }
  if (typeof payload.sub !== 'string' || !payload.sub) throw new OidcError('malformed_token', 'ID token has no subject');
  return payload;
}

export const safeEqual = (a: string, b: string) => {
  const left = crypto.createHash('sha256').update(a).digest();
  const right = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(left, right) && a.length === b.length;
};
