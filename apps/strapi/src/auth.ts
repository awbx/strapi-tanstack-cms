/**
 * The project's end-user auth: which methods, providers and delivery
 * callbacks the auth-extras plugin runs with. Switched by `AUTH_FEATURES`
 * (`@cms/shared`); secrets come from env and are checked at boot.
 */
import { AUTH_FEATURES, isOidcProvider } from '@cms/shared';
import { roles, statement } from '@cms/shared/auth-access';

import { consoleSms, magicLink, phoneNumber, strapiAuth } from './plugins/auth-extras/builder';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Env = any;

export const authConfig = (env: Env) => {
  const clientURL = env('CLIENT_URL', 'http://localhost:3000').replace(/\/+$/, '');
  // Blank entries in .env mean "unset".
  const optional = (key: string): string | undefined => env(key) || undefined;

  return strapiAuth({
    clientURL,
    emailAndPassword: {
      enabled: AUTH_FEATURES.password,
      requireEmailVerification: AUTH_FEATURES.emailConfirmation,
    },
    // Grant providers (github, discord, ...): `<PROVIDER>_CLIENT_ID` / `<PROVIDER>_CLIENT_SECRET`.
    socialProviders: Object.fromEntries(
      AUTH_FEATURES.oauth
        .filter((provider) => !isOidcProvider(provider))
        .map((provider) => [
          provider,
          {
            clientId: env(`${provider.toUpperCase()}_CLIENT_ID`),
            clientSecret: env(`${provider.toUpperCase()}_CLIENT_SECRET`),
          },
        ]),
    ),
    // OpenID Connect (README "Sign-in with Microsoft, Google or OpenID
    // Connect"). Redirect URI: `${CLIENT_URL}/api/oauth/<provider>/callback`.
    oidcProviders: {
      ...(AUTH_FEATURES.oauth.includes('microsoft') && {
        microsoft: {
          clientId: optional('MICROSOFT_CLIENT_ID'),
          clientSecret: optional('MICROSOFT_CLIENT_SECRET'),
          // A tenant id (one organization), organizations, consumers or common.
          tenant: optional('MICROSOFT_TENANT') ?? 'organizations',
          authority: optional('MICROSOFT_AUTHORITY'),
        },
      }),
      ...(AUTH_FEATURES.oauth.includes('google') && {
        google: {
          clientId: optional('GOOGLE_CLIENT_ID'),
          clientSecret: optional('GOOGLE_CLIENT_SECRET'),
          issuer: optional('GOOGLE_ISSUER'),
          // Only accounts of one Google Workspace domain (Google's `hd`), when set.
          ...(optional('GOOGLE_HOSTED_DOMAIN') && { authorizationParams: { hd: optional('GOOGLE_HOSTED_DOMAIN')! } }),
        },
      }),
      // Any OpenID Connect provider (Keycloak, Authentik, Okta, ...), by its issuer.
      // AUTH_OIDC_*: OIDC_* is the admin panel's SSO (oidc-sso plugin).
      ...(AUTH_FEATURES.oauth.includes('oidc') && {
        oidc: {
          issuer: optional('AUTH_OIDC_ISSUER'),
          clientId: optional('AUTH_OIDC_CLIENT_ID'),
          clientSecret: optional('AUTH_OIDC_CLIENT_SECRET'),
          ...(optional('AUTH_OIDC_SCOPES') && { scope: optional('AUTH_OIDC_SCOPES')!.split(/[\s,]+/).filter(Boolean) }),
        },
      }),
    },
    // Emails these providers vouch for (Google's email_verified, Entra's
    // xms_edov) link to an existing account with that email.
    accountLinking: { trustedProviders: ['google', 'microsoft', 'oidc'] },
    plugins: [
      // Default delivery: Strapi's email plugin (SMTP_* env).
      AUTH_FEATURES.magicLink && magicLink({ url: `${clientURL}/auth/magic-link` }),
      // Replace consoleSms() with the project's SMS gateway before production.
      AUTH_FEATURES.phoneOtp && phoneNumber({ sendOTP: consoleSms(), signUpOnVerify: true }),
    ],
    accessControl: AUTH_FEATURES.accessControl && { statement, roles, defaultRole: 'member' },
    // Deleting an account without a password needs a sign-in this recent (seconds).
    account: { reauthMaxAge: env.int('AUTH_REAUTH_MAX_AGE', 600) },
  });
};
