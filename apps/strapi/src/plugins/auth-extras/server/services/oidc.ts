/**
 * OpenID Connect sign-in, run by auth-extras (not users-permissions' grant):
 *
 *   authorize   state, nonce and PKCE verifier drawn here; the state's hash
 *               stored (single use); the provider's authorization URL and a
 *               sealed transaction (AES-256-GCM: state, nonce, verifier,
 *               intent, the linking user, expiry) go back to the client's
 *               server, which keeps the transaction in an httpOnly cookie.
 *   callback    the client's server brings the provider's `code` and
 *               `state` with that cookie's transaction: the transaction
 *               opens and is unexpired, its state matches and is used up
 *               (a replayed answer fails), the code is exchanged with the
 *               verifier, and the ID token is verified (signature on the
 *               provider's JWKS, issuer, audience, expiry, nonce, Microsoft's
 *               tenant) before any account is looked at.
 *
 * The state is bound to the browser by the cookie (an answer meant for
 * another browser, a login CSRF, does not open there) and to the server by
 * the stored hash. Providers are presets with discovery (../oidc/registry).
 */
import crypto from 'crypto';
import { errors } from '@strapi/utils';

import type { OidcProviderOptions, OidcProviderType } from '../../builder';
import { checkClaims, createJwksCache, decodeJwt, jsonFetcher, maxAgeOf, OidcError, safeEqual, verifySignature, type FetchJson, type JsonObject } from '../oidc/jwt';
import { presetFor, type DiscoveryDocument, type OidcPreset, type OidcProfile } from '../oidc/registry';
import { AUTH_ERROR_CODES, getConfig, getService, hashSecret } from '../utils';

/** How long a sign-in may take at the provider (the client's cookie lives as long). */
export const OIDC_TRANSACTION_TTL = 10 * 60;

export type OidcIntent = 'signIn' | 'link';

interface Transaction {
  v: 1;
  /** Provider. */
  p: string;
  /** State. */
  s: string;
  /** Nonce. */
  n: string;
  /** PKCE code verifier. */
  cv: string;
  i: OidcIntent;
  /** The user linking the provider (`link`). */
  u: number | null;
  /** Expiry, epoch seconds. */
  exp: number;
}

const random = () => crypto.randomBytes(32).toString('base64url');

/** The failure the client sees: OAUTH_FAILED, with the reason (no secrets in it) for logs and tests. */
export const oidcFailure = (reason: string, message = 'Sign-in with the provider failed. Try again.') =>
  new errors.ApplicationError(message, { code: AUTH_ERROR_CODES.oauthFailed, reason });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default ({ strapi }: { strapi: any }) => {
  let fetchJson: FetchJson | undefined;
  const fetcher = () => (fetchJson ??= jsonFetcher({ requireHttps: process.env.NODE_ENV === 'production' }));
  const jwks = createJwksCache({ fetchJson: (url, init) => fetcher()(url, init) });
  const discoveries = new Map<string, { document: DiscoveryDocument; expiresAt: number }>();

  const clientURL = () => getConfig().clientURL?.replace(/\/+$/, '');

  function providerOf(name: string): { options: OidcProviderOptions & { type: OidcProviderType }; preset: OidcPreset } {
    const options = getConfig().oidcProviders[name];
    if (!options) throw new errors.NotFoundError('Unknown provider');
    return { options, preset: presetFor(options) };
  }

  /** The `redirect_uri`: the client's relay route (first-party cookies; the browser never talks to Strapi). */
  const redirectURL = (name: string) =>
    getConfig().oidcProviders[name]?.redirectURL ?? `${clientURL()}/api/oauth/${encodeURIComponent(name)}/callback`;

  /** The sealing key: from the plugin secret (or users-permissions' JWT secret), never stored. */
  const sealKey = () => crypto.createHash('sha256').update(`auth-extras:oidc-transaction:${hashSecret('oidc-transaction')}`).digest();

  function seal(transaction: Transaction): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', sealKey(), iv);
    cipher.setAAD(Buffer.from(`oidc:${transaction.p}`));
    const body = Buffer.concat([cipher.update(JSON.stringify(transaction), 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
  }

  function open(sealed: string, provider: string): Transaction {
    try {
      const raw = Buffer.from(sealed, 'base64url');
      const decipher = crypto.createDecipheriv('aes-256-gcm', sealKey(), raw.subarray(0, 12));
      decipher.setAAD(Buffer.from(`oidc:${provider}`));
      decipher.setAuthTag(raw.subarray(12, 28));
      const json = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
      const value = JSON.parse(json) as Transaction;
      if (value.v !== 1 || value.p !== provider) throw new Error();
      return value;
    } catch {
      // Forged, tampered with, or sealed for another provider.
      throw new OidcError('bad_transaction', 'The sign-in transaction is not valid');
    }
  }

  async function discovery(preset: OidcPreset): Promise<DiscoveryDocument> {
    const cached = discoveries.get(preset.discoveryURL);
    if (cached && cached.expiresAt > Date.now()) return cached.document;
    const { status, body, headers } = await fetcher()(preset.discoveryURL);
    if (status !== 200) throw new OidcError('discovery_unavailable', `Discovery ${preset.discoveryURL} answered ${status}`);
    for (const key of ['issuer', 'authorization_endpoint', 'token_endpoint', 'jwks_uri'] as const) {
      if (typeof body[key] !== 'string') throw new OidcError('bad_discovery', `Discovery document has no ${key}`);
    }
    const document = body as DiscoveryDocument;
    preset.checkDiscovery(document);
    const methods = document.code_challenge_methods_supported;
    if (Array.isArray(methods) && !methods.includes('S256')) {
      throw new OidcError('bad_discovery', 'The provider does not support PKCE (S256)');
    }
    discoveries.set(preset.discoveryURL, { document, expiresAt: Date.now() + maxAgeOf(headers, 3600) * 1000 });
    return document;
  }

  /** `client_secret_post` for the presets and providers that only take it, else `client_secret_basic` (the spec's default). */
  function tokenAuth(preset: OidcPreset, document: DiscoveryDocument) {
    if (preset.type !== 'oidc') return 'post';
    const methods = document.token_endpoint_auth_methods_supported;
    if (!Array.isArray(methods) || methods.includes('client_secret_basic')) return 'basic';
    if (methods.includes('client_secret_post')) return 'post';
    throw new OidcError('config', 'The provider accepts neither client_secret_basic nor client_secret_post');
  }

  async function exchange(name: string, code: string, verifier: string) {
    const { options, preset } = providerOf(name);
    const document = await discovery(preset);
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectURL(name),
      code_verifier: verifier,
      client_id: options.clientId ?? '',
    });
    const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' };
    if (tokenAuth(preset, document) === 'basic') {
      const encode = (value: string) => encodeURIComponent(value);
      headers.authorization = `Basic ${Buffer.from(`${encode(options.clientId ?? '')}:${encode(options.clientSecret ?? '')}`).toString('base64')}`;
    } else {
      form.set('client_secret', options.clientSecret ?? '');
    }
    const { status, body } = await fetcher()(document.token_endpoint, { method: 'POST', headers, body: form.toString() });
    if (status !== 200) {
      // invalid_grant: a used, expired or foreign code, or a verifier that does not match.
      throw new OidcError('token_exchange', `Token endpoint answered ${status} ${typeof body.error === 'string' ? body.error : ''}`.trim());
    }
    if (typeof body.id_token !== 'string') throw new OidcError('no_id_token', 'The provider returned no ID token');
    return { idToken: body.id_token, document, options, preset };
  }

  async function verifyIdToken(idToken: string, nonce: string, document: DiscoveryDocument, options: OidcProviderOptions, preset: OidcPreset): Promise<JsonObject> {
    const jwt = decodeJwt(idToken);
    const key = await jwks.keyFor(document.jwks_uri, jwt.header);
    if (!verifySignature(jwt, key)) throw new OidcError('bad_signature', 'The ID token signature does not verify');
    const claims = checkClaims(jwt.payload, {
      issuer: preset.issuer(document),
      audience: options.clientId ?? '',
      nonce,
      // The token comes straight from the token endpoint: it was issued just now.
      maxAge: OIDC_TRANSACTION_TTL,
    });
    preset.checkClaims(claims, document);
    return claims;
  }

  return {
    redirectURL,
    providers: () => Object.keys(getConfig().oidcProviders),

    /** Starts a sign-in (or a link for `userId`): the provider's URL and the sealed transaction. */
    async authorize(name: string, { intent, userId, ip }: { intent: OidcIntent; userId?: number | null; ip?: string }) {
      const { options, preset } = providerOf(name);
      if (intent === 'link' && !userId) throw new errors.UnauthorizedError('Sign in to link a provider');
      let document: DiscoveryDocument;
      try {
        document = await discovery(preset);
      } catch (error) {
        strapi.log.warn(`[auth-extras] ${name}: ${(error as Error).message}`);
        throw oidcFailure((error as OidcError).reason ?? 'discovery_unavailable', 'The provider is unavailable. Try again later.');
      }
      const state = random();
      const nonce = random();
      const verifier = random();
      await getService('verification').createOAuthState(name, state, OIDC_TRANSACTION_TTL, ip);

      const url = new URL(document.authorization_endpoint);
      const params: Record<string, string> = {
        ...preset.authorizationParams,
        client_id: options.clientId ?? '',
        response_type: 'code',
        redirect_uri: redirectURL(name),
        scope: preset.scope.join(' '),
        state,
        nonce,
        code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
      };
      for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

      const transaction = seal({
        v: 1,
        p: name,
        s: state,
        n: nonce,
        cv: verifier,
        i: intent,
        u: intent === 'link' ? (userId ?? null) : null,
        exp: Math.floor(Date.now() / 1000) + OIDC_TRANSACTION_TTL,
      });
      return { url: url.toString(), transaction };
    },

    /**
     * The provider's answer: checks the transaction, the state and the ID
     * token, then the profile. `userId`: the signed-in caller (must be the
     * one who started a link).
     */
    async callback(
      name: string,
      { code, state, transaction, userId }: { code: string; state: string; transaction: string; userId?: number | null },
    ): Promise<{ intent: OidcIntent; userId: number | null; profile: OidcProfile }> {
      providerOf(name);
      try {
        const tx = open(transaction, name);
        if (tx.exp <= Math.floor(Date.now() / 1000)) throw new OidcError('expired_transaction', 'The sign-in took too long');
        if (!safeEqual(tx.s, state)) throw new OidcError('state_mismatch', 'The provider answered another sign-in');
        if (tx.i === 'link' && (!userId || userId !== tx.u)) {
          throw new OidcError('link_user_mismatch', 'The account that started the link is not the one signed in');
        }
        if (!(await getService('verification').consumeOAuthState(name, state))) {
          throw new OidcError('state_used', 'This sign-in was already completed or has expired');
        }
        const { idToken, document, options, preset } = await exchange(name, code, tx.cv);
        const claims = await verifyIdToken(idToken, tx.n, document, options, preset);
        return { intent: tx.i, userId: tx.u, profile: preset.profile(claims) };
      } catch (error) {
        if (!(error instanceof OidcError)) throw error;
        strapi.log.warn(`[auth-extras] ${name} sign-in refused: ${error.reason}: ${error.message}`);
        throw oidcFailure(error.reason);
      }
    },

    /** Tests: forget cached discovery documents and keys. */
    clearCaches() {
      discoveries.clear();
      jwks.clear();
    },
  };
};
