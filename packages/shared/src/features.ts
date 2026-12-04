/**
 * OAuth providers users-permissions can sign users in with (its grant
 * providers). Each one needs `<PROVIDER>_CLIENT_ID` and
 * `<PROVIDER>_CLIENT_SECRET` in Strapi's env when enabled.
 */
export type OAuthProvider =
  | 'auth0'
  | 'cas'
  | 'cognito'
  | 'discord'
  | 'facebook'
  | 'github'
  | 'google'
  | 'instagram'
  | 'keycloak'
  | 'linkedin'
  | 'microsoft'
  | 'patreon'
  | 'reddit'
  | 'twitch'
  | 'twitter'
  | 'vk';

/**
 * Isomorphic feature switches, read by Strapi (`config/plugins.ts`) and the
 * client. Everything is opt-in: a fresh project ships without end-user auth.
 *
 * A disabled feature is removed on the server (routes not registered) and in
 * the UI (routes and controls not rendered). Secrets live in env; Strapi fails
 * at boot when an enabled method is missing its secret.
 */
export const FEATURES = {
  auth: {
    /** Master switch: end-user sign-in on Strapi users-permissions (the auth-extras plugin). */
    enabled: false,
    methods: {
      /** Email and password (`/auth/local`, `/auth/local/register`). */
      password: true,
      /** Passwordless sign-in by email link (`/auth/magic-link/*`). */
      magicLink: false,
      /** Sign-in with a one-time code sent by SMS (`/auth/phone/*`). */
      phoneOtp: false,
      /** OAuth providers, e.g. `['google']`. */
      oauth: [] as OAuthProvider[],
    },
    /** Password sign-up must confirm the email address before signing in. */
    emailConfirmation: true,
    /** Typed statements and roles (`@cms/shared/auth-access`), enforced by `plugin::auth-extras.can`. */
    accessControl: false,
  },
} as const;

/**
 * Sub-flags resolved against the master switch, so consumers never have to
 * check both.
 */
export const AUTH_FEATURES = {
  enabled: FEATURES.auth.enabled,
  password: FEATURES.auth.enabled && FEATURES.auth.methods.password,
  magicLink: FEATURES.auth.enabled && FEATURES.auth.methods.magicLink,
  phoneOtp: FEATURES.auth.enabled && FEATURES.auth.methods.phoneOtp,
  oauth: (FEATURES.auth.enabled ? FEATURES.auth.methods.oauth : []) as readonly OAuthProvider[],
  emailConfirmation: FEATURES.auth.enabled && FEATURES.auth.emailConfirmation,
  accessControl: FEATURES.auth.enabled && FEATURES.auth.accessControl,
};
