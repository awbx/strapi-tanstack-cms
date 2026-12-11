/**
 * better-auth-shaped configuration for the auth-extras plugin:
 *
 *   'auth-extras': {
 *     enabled: AUTH_FEATURES.enabled,
 *     config: strapiAuth({
 *       emailAndPassword: { enabled: true, requireEmailVerification: true },
 *       socialProviders: { google: { clientId: env('GOOGLE_CLIENT_ID'), clientSecret: env('GOOGLE_CLIENT_SECRET') } },
 *       accountLinking: { trustedProviders: ['google'] },
 *       plugins: [magicLink({ url }), phoneNumber({ sendOTP, signUpOnVerify: true })],
 *     }),
 *   }
 *
 * `strapiAuth` returns a plain object keyed by feature (no arrays), so
 * `config/env/<env>/plugins.ts` can override parts of it with lodash merge.
 */
import type { Roles, Statement } from '@cms/shared/auth-access';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

export interface SendMagicLinkData {
  email: string;
  /** The client page with `?token=` (and `callbackURL`) to put in the email. */
  url: string;
  token: string;
}
export type SendMagicLink = (data: SendMagicLinkData, ctx: { strapi: Strapi }) => Promise<void> | void;

export interface SendOTPData {
  phoneNumber: string;
  code: string;
}
export type SendOTP = ((data: SendOTPData, ctx: { strapi: Strapi }) => Promise<void> | void) & {
  /** Set by dev-only adapters (`consoleSms`): refused in production. */
  devOnly?: boolean;
  /** Dev-only adapters: the last code sent to a number (E2E tests). */
  lastCode?: (phoneNumber: string) => string | undefined;
};

export interface MagicLinkOptions {
  /**
   * Absolute URL of the client page that verifies the token
   * (`POST /auth/magic-link/verify`), e.g. `${CLIENT_URL}/auth/magic-link`.
   */
  url: string;
  /** Delivers the link. Defaults to Strapi's email plugin (needs SMTP_HOST). */
  sendMagicLink?: SendMagicLink;
  /** Seconds. Default 15 minutes. */
  expiresIn?: number;
  /** Verifying a link for an unknown email creates the user. Default true. */
  signUpOnVerify?: boolean;
  /** Subject of the default email. */
  subject?: string;
}

export interface PhoneNumberOptions {
  /** Delivers the code. Per project (SMS gateway); `consoleSms()` in dev. */
  sendOTP: SendOTP;
  /** Verifying a code for an unknown number creates the user. Default false. */
  signUpOnVerify?: boolean;
  /** Seconds. Default 5 minutes. */
  expiresIn?: number;
  /** Wrong codes allowed before the code is dead. Default 5. */
  allowedAttempts?: number;
  /** users-permissions requires an email: placeholder for phone-only users. */
  getTempEmail?: (phoneNumber: string) => string;
}

export interface SocialProviderProfile {
  /** The provider's stable user id. Falls back to the email. */
  id?: string;
  email: string;
  /** Whether the provider verified the email. Built-in providers that check it default to true. */
  emailVerified?: boolean;
  username?: string;
}

export interface SocialProviderOptions {
  clientId?: string;
  clientSecret?: string;
  scope?: string[];
  /**
   * Client URL users-permissions redirects to after the provider round-trip;
   * that page calls `GET /auth/<provider>/callback`. Defaults to
   * `${clientURL}/auth/callback/<provider>`.
   */
  callbackURL?: string;
  /**
   * The `redirect_uri` the provider sends the browser back to (register it
   * with the provider). The client's OAuth relay passes it on to Strapi's
   * `/api/connect/<provider>/callback`, so the browser only ever talks to the
   * site. Defaults to `${clientURL}/api/oauth/<provider>/callback`.
   */
  redirectURL?: string;
  /** Tenant subdomain (auth0, cognito, keycloak, ...). */
  subdomain?: string;
  /** Custom (non built-in) OAuth 2 provider: endpoints and profile lookup. */
  authorizeURL?: string;
  tokenURL?: string;
  getUserInfo?: (data: { accessToken: string; grantResponse: Record<string, unknown> }) => Promise<SocialProviderProfile>;
}

/** Built-in OpenID Connect provider kinds (server/oidc/registry.ts). */
export type OidcProviderType = 'microsoft' | 'google' | 'oidc';

/**
 * An OpenID Connect provider run by auth-extras itself (not users-permissions'
 * grant): authorization code flow with PKCE, state and nonce; the ID token's
 * signature (provider's JWKS), issuer, audience, expiry and nonce are checked
 * before anyone is signed in. Endpoints come from the issuer's discovery
 * document, so a new provider is configuration only.
 */
export interface OidcProviderOptions {
  /** Which preset: `microsoft` (Entra ID v2.0), `google`, or `oidc` (any issuer). Default: the provider's key when it names one, else `oidc`. */
  type?: OidcProviderType;
  clientId?: string;
  clientSecret?: string;
  /**
   * Microsoft: the tenant. A tenant id (or a verified domain) for one
   * organization (the token's `tid` must match), `organizations` (any work
   * or school account), `consumers` (personal accounts) or `common` (both).
   * Default `organizations`.
   */
  tenant?: string;
  /** Microsoft: the login host. Default `https://login.microsoftonline.com` (sovereign clouds, tests). */
  authority?: string;
  /** `oidc` (required) and `google` (default `https://accounts.google.com`): the issuer, discovery at `<issuer>/.well-known/openid-configuration`. */
  issuer?: string;
  /** Scopes. Default `openid email profile`. */
  scope?: string[];
  /**
   * The `redirect_uri` registered with the provider: the client's relay.
   * Default `${clientURL}/api/oauth/<provider>/callback`.
   */
  redirectURL?: string;
  /**
   * Google: only accounts of this Google Workspace domain. Checked on the ID
   * token (`hd` claim), not only asked for in the request (where anyone can
   * edit it out).
   */
  hostedDomain?: string;
  /** Extra authorization request parameters (e.g. `{ prompt: 'select_account' }`). */
  authorizationParams?: Record<string, string>;
}

export interface AccessControlOptions {
  statement: Statement;
  roles: Roles<Statement>;
  /** Role (a key of `roles`) new users get. Default: users-permissions' `authenticated`. */
  defaultRole?: string;
}

export interface MagicLinkPlugin {
  id: 'magicLink';
  options: MagicLinkOptions;
}
export interface PhoneNumberPlugin {
  id: 'phoneNumber';
  options: PhoneNumberOptions;
}
export type AuthPlugin = MagicLinkPlugin | PhoneNumberPlugin;

export interface StrapiAuthOptions {
  emailAndPassword?: {
    enabled?: boolean;
    /** Password sign-ups confirm their email before they can sign in. */
    requireEmailVerification?: boolean;
    /** Only existing users sign in (no `/auth/local/register`). */
    disableSignUp?: boolean;
  };
  /** Translated into the users-permissions grant config at boot. */
  socialProviders?: Record<string, SocialProviderOptions | undefined>;
  /** OpenID Connect providers (`microsoft`, `google`, `oidc`), run by auth-extras. */
  oidcProviders?: Record<string, OidcProviderOptions | undefined>;
  accountLinking?: {
    enabled?: boolean;
    /** Providers whose verified email may be linked to an existing account. */
    trustedProviders?: string[];
  };
  plugins?: Array<AuthPlugin | false | null | undefined>;
  accessControl?: AccessControlOptions | false;
  /** Base URL of the client, for default callback URLs. */
  clientURL?: string;
  /**
   * Limits on the send endpoints, per identifier and per IP, over `window`
   * seconds; `oauthStartsPerIp`: OpenID Connect sign-ins started per IP;
   * `maxOtpFailuresPerDay`: wrong text codes per number over 24 hours, across
   * new codes (default 20; the guessing budget of a number).
   */
  rateLimit?: { window?: number; maxPerIdentifier?: number; maxPerIp?: number; oauthStartsPerIp?: number; maxOtpFailuresPerDay?: number };
  /** HMAC key for stored token hashes. Defaults to users-permissions' JWT secret. */
  secret?: string;
  /**
   * `DELETE /auth/me`: an account without a password must have signed in
   * within `reauthMaxAge` seconds (default 10 minutes); with one, it gives it.
   */
  account?: { reauthMaxAge?: number };
}

/** The plugin's resolved config (`strapi.config.get('plugin::auth-extras')`). */
export interface AuthExtrasConfig {
  emailAndPassword: { enabled: boolean; requireEmailVerification: boolean; disableSignUp: boolean };
  socialProviders: Record<string, SocialProviderOptions>;
  oidcProviders: Record<string, OidcProviderOptions & { type: OidcProviderType }>;
  accountLinking: { enabled: boolean; trustedProviders: string[] };
  magicLink?: MagicLinkOptions & { expiresIn: number; signUpOnVerify: boolean };
  phoneNumber?: PhoneNumberOptions & { expiresIn: number; signUpOnVerify: boolean; allowedAttempts: number };
  accessControl?: AccessControlOptions;
  clientURL?: string;
  rateLimit: { window: number; maxPerIdentifier: number; maxPerIp: number; oauthStartsPerIp: number; maxOtpFailuresPerDay: number };
  secret?: string;
  account: { reauthMaxAge: number };
}

export const magicLink = (options: MagicLinkOptions): MagicLinkPlugin => ({ id: 'magicLink', options });

export const phoneNumber = (options: PhoneNumberOptions): PhoneNumberPlugin => ({ id: 'phoneNumber', options });

export function strapiAuth(options: StrapiAuthOptions = {}): AuthExtrasConfig {
  const plugins = (options.plugins ?? []).filter(Boolean) as AuthPlugin[];
  const ml = plugins.find((p): p is MagicLinkPlugin => p.id === 'magicLink');
  const phone = plugins.find((p): p is PhoneNumberPlugin => p.id === 'phoneNumber');
  const socialProviders = Object.fromEntries(
    Object.entries(options.socialProviders ?? {}).filter((entry): entry is [string, SocialProviderOptions] => !!entry[1]),
  );

  return {
    emailAndPassword: {
      enabled: options.emailAndPassword?.enabled ?? true,
      requireEmailVerification: options.emailAndPassword?.requireEmailVerification ?? true,
      disableSignUp: options.emailAndPassword?.disableSignUp ?? false,
    },
    socialProviders,
    oidcProviders: Object.fromEntries(
      Object.entries(options.oidcProviders ?? {}).flatMap(([name, provider]) =>
        provider
          ? [[name, { ...provider, type: provider.type ?? (['microsoft', 'google'].includes(name) ? (name as OidcProviderType) : 'oidc') }]]
          : [],
      ),
    ),
    accountLinking: {
      enabled: options.accountLinking?.enabled ?? true,
      trustedProviders: options.accountLinking?.trustedProviders ?? [],
    },
    ...(ml && {
      magicLink: { ...ml.options, expiresIn: ml.options.expiresIn ?? 15 * 60, signUpOnVerify: ml.options.signUpOnVerify ?? true },
    }),
    ...(phone && {
      phoneNumber: {
        ...phone.options,
        expiresIn: phone.options.expiresIn ?? 5 * 60,
        signUpOnVerify: phone.options.signUpOnVerify ?? false,
        allowedAttempts: phone.options.allowedAttempts ?? 5,
      },
    }),
    ...(options.accessControl && { accessControl: options.accessControl }),
    ...(options.clientURL && { clientURL: options.clientURL }),
    rateLimit: {
      window: options.rateLimit?.window ?? 15 * 60,
      maxPerIdentifier: options.rateLimit?.maxPerIdentifier ?? 5,
      maxPerIp: options.rateLimit?.maxPerIp ?? 30,
      oauthStartsPerIp: options.rateLimit?.oauthStartsPerIp ?? 30,
      maxOtpFailuresPerDay: options.rateLimit?.maxOtpFailuresPerDay ?? 20,
    },
    ...(options.secret && { secret: options.secret }),
    account: { reauthMaxAge: options.account?.reauthMaxAge ?? 10 * 60 },
  };
}

/**
 * Dev SMS adapter: logs the code and keeps the last one per number, which the
 * env-gated `GET /auth/phone/dev/last-otp` route exposes to E2E tests. Refused
 * at boot in production.
 */
export function consoleSms(): SendOTP {
  const last = new Map<string, string>();
  const send: SendOTP = ({ phoneNumber, code }, { strapi }) => {
    last.set(phoneNumber, code);
    strapi.log.info(`[auth-extras] OTP for ${phoneNumber}: ${code}`);
  };
  send.devOnly = true;
  send.lastCode = (phoneNumber) => last.get(phoneNumber);
  return send;
}
