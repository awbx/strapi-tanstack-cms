/**
 * OpenID Connect provider presets. A preset knows where the provider's
 * discovery document is, which issuers its ID tokens may carry, any extra
 * claim it must check, and how to read the profile; endpoints and keys come
 * from discovery. Adding a provider is configuration: an `oidc` entry with
 * its issuer, or a preset here for one with quirks.
 *
 * Email verification (what account linking by email trusts):
 * - Google: `email_verified: true`. With `hostedDomain`, only accounts of
 *   that Workspace domain (the ID token's `hd` claim) sign in at all.
 * - Microsoft Entra ID: the `email` claim is whatever the account's mail
 *   attribute says, which a tenant admin can set to any address (the
 *   "nOAuth" takeover). It counts as verified only with `xms_edov: true`
 *   (email domain owner verified: the domain is a verified domain of the
 *   user's tenant), an optional claim the app registration must add.
 * - Any other issuer: `email_verified: true`.
 */
import type { OidcProviderOptions, OidcProviderType } from '../../builder';
import { OidcError, type JsonObject } from './jwt';

/** Microsoft's tenant of personal (consumer) accounts. */
export const MICROSOFT_CONSUMERS_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';
const MICROSOFT_MULTI_TENANTS = new Set(['common', 'organizations', 'consumers']);
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DiscoveryDocument extends JsonObject {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  token_endpoint_auth_methods_supported?: string[];
  code_challenge_methods_supported?: string[];
}

export interface OidcProfile {
  /** Stable id of the user at the provider. */
  id: string;
  email: string | null;
  /** The provider vouches for the email (see the rules at the top). */
  emailVerified: boolean;
  firstName?: string;
  lastName?: string;
  username?: string;
}

export interface OidcPreset {
  type: OidcProviderType;
  discoveryURL: string;
  scope: string[];
  authorizationParams: Record<string, string>;
  /** Whether the discovery document's `issuer` is acceptable for this configuration. */
  checkDiscovery(discovery: DiscoveryDocument): void;
  /** The `iss` rule for ID tokens, from the discovery document. */
  issuer(discovery: DiscoveryDocument): string | string[] | ((claims: JsonObject) => boolean);
  /** Provider-specific claim checks after the standard ones (Microsoft's tenant). */
  checkClaims(claims: JsonObject, discovery: DiscoveryDocument): void;
  profile(claims: JsonObject): OidcProfile;
}

const trimSlash = (value: string) => value.replace(/\/+$/, '');
const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const isTrue = (value: unknown) => value === true || value === 'true' || value === 1 || value === '1';

const names = (claims: JsonObject) => ({
  firstName: str(claims.given_name)?.slice(0, 60),
  lastName: str(claims.family_name)?.slice(0, 60),
});

function microsoft(options: OidcProviderOptions): OidcPreset {
  const authority = trimSlash(options.authority ?? 'https://login.microsoftonline.com');
  const tenant = (options.tenant ?? 'organizations').trim();
  const multi = MICROSOFT_MULTI_TENANTS.has(tenant.toLowerCase());
  /** Single tenant: its id, from the discovery document's issuer (the tenant may be configured by domain). */
  const tenantIdOf = (discovery: DiscoveryDocument) => {
    const match = /\/([0-9a-f-]{36})\/v2\.0\/?$/i.exec(discovery.issuer);
    return match?.[1]?.toLowerCase();
  };

  return {
    type: 'microsoft',
    discoveryURL: `${authority}/${encodeURIComponent(tenant)}/v2.0/.well-known/openid-configuration`,
    scope: options.scope ?? ['openid', 'email', 'profile'],
    authorizationParams: { prompt: 'select_account', ...options.authorizationParams },
    checkDiscovery(discovery) {
      if (!discovery.issuer.startsWith(`${authority}/`)) {
        throw new OidcError('bad_discovery', `Microsoft discovery issuer ${discovery.issuer} is not under ${authority}`);
      }
      if (!multi && !tenantIdOf(discovery)) {
        throw new OidcError('bad_discovery', `Microsoft tenant "${tenant}" has no tenant id in its issuer`);
      }
    },
    issuer(discovery) {
      // Multi-tenant discovery says `.../{tenantid}/v2.0`: the token's own tenant goes there.
      if (!discovery.issuer.includes('{tenantid}')) return discovery.issuer;
      return (claims) =>
        typeof claims.tid === 'string' && GUID.test(claims.tid) && claims.iss === discovery.issuer.replace('{tenantid}', claims.tid);
    },
    checkClaims(claims, discovery) {
      const tid = typeof claims.tid === 'string' ? claims.tid.toLowerCase() : '';
      if (!GUID.test(tid)) throw new OidcError('wrong_tenant', 'Microsoft ID token has no tenant id');
      if (!multi) {
        if (tid !== tenantIdOf(discovery) || (GUID.test(tenant) && tid !== tenant.toLowerCase())) {
          throw new OidcError('wrong_tenant', 'Microsoft account is not in the configured tenant');
        }
      } else if (tenant.toLowerCase() === 'organizations' && tid === MICROSOFT_CONSUMERS_TENANT) {
        throw new OidcError('wrong_tenant', 'Personal Microsoft accounts are not accepted');
      } else if (tenant.toLowerCase() === 'consumers' && tid !== MICROSOFT_CONSUMERS_TENANT) {
        throw new OidcError('wrong_tenant', 'Only personal Microsoft accounts are accepted');
      }
    },
    profile(claims) {
      const email = str(claims.email)?.toLowerCase() ?? null;
      const tid = str(claims.tid);
      const oid = str(claims.oid);
      return {
        // tid + oid: the user in the directory, the same for every app registration (sub is per app).
        id: tid && oid ? `${tid.toLowerCase()}:${oid.toLowerCase()}` : String(claims.sub),
        email,
        emailVerified: !!email && isTrue(claims.xms_edov),
        ...names(claims),
      };
    },
  };
}

function google(options: OidcProviderOptions): OidcPreset {
  const issuer = trimSlash(options.issuer ?? 'https://accounts.google.com');
  const hostedDomain = options.hostedDomain?.trim().toLowerCase() || undefined;
  return {
    type: 'google',
    discoveryURL: `${issuer}/.well-known/openid-configuration`,
    scope: options.scope ?? ['openid', 'email', 'profile'],
    // `hd` in the request only preselects the domain at Google: the ID token's `hd` claim is what counts (checkClaims).
    authorizationParams: { prompt: 'select_account', ...(hostedDomain && { hd: hostedDomain }), ...options.authorizationParams },
    checkDiscovery(discovery) {
      if (trimSlash(discovery.issuer) !== issuer) throw new OidcError('bad_discovery', `Discovery issuer ${discovery.issuer} is not ${issuer}`);
    },
    // Google's tokens may say `accounts.google.com` without the scheme.
    issuer: (discovery) => (issuer === 'https://accounts.google.com' ? [discovery.issuer, 'accounts.google.com'] : discovery.issuer),
    checkClaims(claims) {
      if (hostedDomain && (typeof claims.hd !== 'string' || claims.hd.toLowerCase() !== hostedDomain)) {
        throw new OidcError('wrong_domain', `Google account is not in the ${hostedDomain} Workspace domain`);
      }
    },
    profile(claims) {
      const email = str(claims.email)?.toLowerCase() ?? null;
      return { id: String(claims.sub), email, emailVerified: !!email && isTrue(claims.email_verified), ...names(claims) };
    },
  };
}

function generic(options: OidcProviderOptions): OidcPreset {
  if (!options.issuer) throw new OidcError('config', 'an `oidc` provider needs its issuer');
  const issuer = trimSlash(options.issuer);
  return {
    type: 'oidc',
    discoveryURL: `${issuer}/.well-known/openid-configuration`,
    scope: options.scope ?? ['openid', 'email', 'profile'],
    authorizationParams: { ...options.authorizationParams },
    checkDiscovery(discovery) {
      // OpenID Connect Discovery 4.3: the document's issuer is the one asked for.
      if (trimSlash(discovery.issuer) !== issuer) throw new OidcError('bad_discovery', `Discovery issuer ${discovery.issuer} is not ${issuer}`);
    },
    issuer: (discovery) => discovery.issuer,
    checkClaims() {},
    profile(claims) {
      const email = str(claims.email)?.toLowerCase() ?? null;
      return {
        id: String(claims.sub),
        email,
        emailVerified: !!email && claims.email_verified === true,
        username: str(claims.preferred_username),
        ...names(claims),
      };
    },
  };
}

const PRESETS: Record<OidcProviderType, (options: OidcProviderOptions) => OidcPreset> = { microsoft, google, oidc: generic };

export function presetFor(options: OidcProviderOptions & { type: OidcProviderType }): OidcPreset {
  const factory = PRESETS[options.type];
  if (!factory) throw new OidcError('config', `unknown OpenID Connect provider type "${options.type}"`);
  return factory(options);
}

/** Problems with one provider's configuration, for the boot check. */
export function configProblems(name: string, options: OidcProviderOptions & { type: OidcProviderType }) {
  const problems: string[] = [];
  if (!PRESETS[options.type]) problems.push(`${name}: unknown type "${options.type}" (microsoft, google or oidc)`);
  if (options.type === 'oidc' && !options.issuer) problems.push(`${name}: issuer is not set`);
  if (options.type === 'microsoft' && options.tenant !== undefined) {
    const tenant = options.tenant.trim();
    if (!MICROSOFT_MULTI_TENANTS.has(tenant.toLowerCase()) && !GUID.test(tenant) && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(tenant)) {
      problems.push(`${name}: tenant "${tenant}" is not a tenant id, a domain, organizations, consumers or common`);
    }
  }
  for (const [key, value] of [['issuer', options.issuer], ['authority', options.authority], ['redirectURL', options.redirectURL]] as const) {
    if (value === undefined) continue;
    try {
      const url = new URL(value);
      if (!/^https?:$/.test(url.protocol)) throw new Error();
    } catch {
      problems.push(`${name}: ${key} is not an http(s) URL`);
    }
  }
  return problems;
}
