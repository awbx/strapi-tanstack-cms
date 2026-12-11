/**
 * OAuth providers end users can sign in with. Each one needs its client id
 * and secret in Strapi's env when enabled (README "Sign-in with Microsoft,
 * Google or OpenID Connect").
 *
 * - `microsoft`, `google` and `oidc` (any OpenID Connect provider, from its
 *   issuer's discovery document) run auth-extras' own OpenID Connect flow:
 *   authorization code with PKCE, state and nonce, ID token verified against
 *   the provider's keys (`OIDC_PROVIDERS`).
 * - The others are users-permissions' grant providers (plain OAuth 2, profile
 *   from the provider's API), `<PROVIDER>_CLIENT_ID` / `_CLIENT_SECRET`.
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
  | 'oidc'
  | 'patreon'
  | 'reddit'
  | 'twitch'
  | 'twitter'
  | 'vk';

/** Every provider name, in the order buttons are shown. */
export const OAUTH_PROVIDERS = [
  'microsoft',
  'google',
  'oidc',
  'auth0',
  'cas',
  'cognito',
  'discord',
  'facebook',
  'github',
  'instagram',
  'keycloak',
  'linkedin',
  'patreon',
  'reddit',
  'twitch',
  'twitter',
  'vk',
] as const satisfies readonly OAuthProvider[];

/** Providers signed in with auth-extras' OpenID Connect flow; the rest use users-permissions' grant flow. */
export const OIDC_PROVIDERS = ['microsoft', 'google', 'oidc'] as const satisfies readonly OAuthProvider[];
export type OidcProvider = (typeof OIDC_PROVIDERS)[number];

export const isOidcProvider = (provider: string): provider is OidcProvider =>
  (OIDC_PROVIDERS as readonly string[]).includes(provider);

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
  /**
   * Cookie consent: the banner, the settings dialog and the consent gates
   * (apps/client/src/lib/consent), texts from Strapi's Cookie consent single
   * type. Off: no banner, embeds load at once, and analytics loads whenever a
   * provider is configured (ANALYTICS_PROVIDER).
   */
  consent: {
    enabled: true,
  },
  /**
   * The newsletter: sign-up with double opt-in (footer, `newsletter-signup`
   * section), one-click unsubscribe and provider sync (README "Newsletter").
   * On by default; `CMS_FEATURES_NEWSLETTER=0` turns it off.
   */
  newsletter: {
    enabled: true,
  },
  // workflow-example:begin
  /**
   * The example request approval workflow (the `workflow-example` Strapi
   * plugin and the client's `features/workflow-example`). Needs `auth`.
   * Remove it with `pnpm workflow-example:remove` (README, "Example workflow").
   */
  workflowExample: {
    enabled: false,
  },
  // workflow-example:end
  /**
   * Site search on Meilisearch: the official `strapi-plugin-meilisearch`
   * indexes published pages, articles and events (one index, one document per
   * locale); the client's `/search` page and the header's ⌘K box query it
   * with a search-only key. On by default: needs `MEILISEARCH_HOST` and keys
   * in env (README, "Search"). Off: no plugin, no Meilisearch, no UI.
   */
  search: {
    enabled: true,
  },
  /**
   * The form builder: forms defined in the admin (JSON Schema + UI schema,
   * `@cms/forms`), their pages, section and embed on the site, submissions
   * with files, notifications and webhooks (README "Forms"). On by default;
   * `CMS_FEATURES_FORMS=0` turns it off (the Strapi plugin is not loaded).
   */
  forms: {
    enabled: true,
  },
} as const;

/**
 * Build-time override for end-to-end tests, read only when set (unset in
 * production, where `FEATURES` alone decides):
 *
 * - `CMS_FEATURES_AUTH=1`: end-user auth on, with every method that needs no
 *   third-party secret (password, magic link, phone OTP) and access control.
 *   OAuth providers and `emailConfirmation` stay as in `FEATURES`.
 * - `CMS_FEATURES_AUTH=0`: end-user auth off.
 * - `CMS_FEATURES_AUTH=password,magic-link,access-control`: end-user auth on
 *   with exactly the listed methods (`password`, `magic-link`, `phone-otp`)
 *   and access control when listed. For a deployment: `phone-otp` needs a
 *   real SMS gateway in production (src/auth.ts), which `1` would require.
 * - OAuth providers are list items too, by name (`OAUTH_PROVIDERS`):
 *   `CMS_FEATURES_AUTH=password,microsoft,google` adds "Continue with
 *   Microsoft" and "Continue with Google", in place of `methods.oauth`. Each
 *   needs its client secret in Strapi's env in production. A list without
 *   providers (and `1`) keeps `methods.oauth`; `0` turns them off.
 *
 * Strapi reads it at boot; the client inlines it when it is built
 * (`define` in apps/client/vite.config.ts), like every other UI switch, so
 * the same value must reach both. Used by `pnpm e2e` (docker-compose.e2e.yml).
 */
export function authFeaturesOverride(): AuthOverride | undefined {
  let value: string | undefined;
  try {
    // Keep this expression literal: the client build replaces it.
    value = process.env.CMS_FEATURES_AUTH;
  } catch {
    // A browser bundle built without the define has no `process`: no override.
    return undefined;
  }
  return parseAuthOverride(value);
}

/** What `CMS_FEATURES_AUTH` turns on, when set. */
export interface AuthOverride {
  enabled: boolean;
  password: boolean;
  magicLink: boolean;
  phoneOtp: boolean;
  accessControl: boolean;
  /** The providers listed, when any; undefined keeps `FEATURES.auth.methods.oauth`. */
  oauth?: OAuthProvider[];
}

const AUTH_OVERRIDE_ITEMS = { password: 'password', 'magic-link': 'magicLink', 'phone-otp': 'phoneOtp', 'access-control': 'accessControl' } as const;

/**
 * `1`/`true`, `0`/`false`, or a comma-separated list of AUTH_OVERRIDE_ITEMS
 * and OAuth provider names (an unknown item throws); unset or empty is no
 * override.
 */
export function parseAuthOverride(value: string | undefined): AuthOverride | undefined {
  const all = (on: boolean): AuthOverride => ({ enabled: on, password: on, magicLink: on, phoneOtp: on, accessControl: on });
  const raw = value?.trim();
  if (!raw) return undefined;
  if (raw === '1' || raw === 'true') return all(true);
  if (raw === '0' || raw === 'false') return { ...all(false), oauth: [] };
  const override: AuthOverride = { ...all(false), enabled: true };
  for (const item of raw.split(',').map((part) => part.trim()).filter(Boolean)) {
    if ((OAUTH_PROVIDERS as readonly string[]).includes(item)) {
      override.oauth = [...new Set([...(override.oauth ?? []), item as OAuthProvider])];
      continue;
    }
    const key = AUTH_OVERRIDE_ITEMS[item as keyof typeof AUTH_OVERRIDE_ITEMS];
    if (!key) {
      throw new Error(
        `CMS_FEATURES_AUTH: unknown item "${item}" (use 1, 0, or a list of ${Object.keys(AUTH_OVERRIDE_ITEMS).join(', ')} and OAuth providers: ${OAUTH_PROVIDERS.join(', ')})`,
      );
    }
    override[key] = true;
  }
  return override;
}

/**
 * `CMS_FEATURES_CONSENT=1|0`: cookie consent on or off, like
 * `CMS_FEATURES_AUTH` (the client inlines it at build time).
 */
export function consentFeaturesOverride(): boolean | undefined {
  let value: string | undefined;
  try {
    // Keep this expression literal: the client build replaces it.
    value = process.env.CMS_FEATURES_CONSENT;
  } catch {
    return undefined;
  }
  if (value === '1' || value === 'true') return true;
  if (value === '0' || value === 'false') return false;
  return undefined;
}

/**
 * `CMS_FEATURES_NEWSLETTER=1|0`: the newsletter on or off, like
 * `CMS_FEATURES_AUTH` (Strapi at boot, the client at build).
 */
export function newsletterOverride(): boolean | undefined {
  let value: string | undefined;
  try {
    // Keep this expression literal: the client build replaces it.
    value = process.env.CMS_FEATURES_NEWSLETTER;
  } catch {
    return undefined;
  }
  if (value === '1' || value === 'true') return true;
  if (value === '0' || value === 'false') return false;
  return undefined;
}

/** Cookie consent, resolved against its override. */
export const CONSENT_FEATURES = {
  enabled: consentFeaturesOverride() ?? FEATURES.consent.enabled,
};

// workflow-example:begin
/**
 * `CMS_FEATURES_WORKFLOW_EXAMPLE=1|0`: the example workflow on or off, like
 * `CMS_FEATURES_AUTH` (same rules: Strapi at boot and admin build, the client
 * at build). On in the E2E stack.
 */
export function workflowExampleOverride(): boolean | undefined {
  let value: string | undefined;
  try {
    // Keep this expression literal: the client build replaces it.
    value = process.env.CMS_FEATURES_WORKFLOW_EXAMPLE;
  } catch {
    return undefined;
  }
  if (value === '1' || value === 'true') return true;
  if (value === '0' || value === 'false') return false;
  return undefined;
}
// workflow-example:end

/**
 * `CMS_FEATURES_SEARCH=1|0`: site search on or off without editing
 * `FEATURES`, like `CMS_FEATURES_AUTH` (same rules: Strapi at boot, the client
 * at build, so the same value must reach both).
 */
export function searchFeaturesOverride(): boolean | undefined {
  let value: string | undefined;
  try {
    // Keep this expression literal: the client build replaces it.
    value = process.env.CMS_FEATURES_SEARCH;
  } catch {
    return undefined;
  }
  if (value === '1' || value === 'true') return true;
  if (value === '0' || value === 'false') return false;
  return undefined;
}

/**
 * `CMS_FEATURES_FORMS=1|0`: the form builder on or off, like
 * `CMS_FEATURES_SEARCH` (Strapi at boot and admin build, the client at build).
 */
export function formsFeaturesOverride(): boolean | undefined {
  let value: string | undefined;
  try {
    // Keep this expression literal: the client build replaces it.
    value = process.env.CMS_FEATURES_FORMS;
  } catch {
    return undefined;
  }
  if (value === '1' || value === 'true') return true;
  if (value === '0' || value === 'false') return false;
  return undefined;
}

/** The form builder, resolved against its override. */
export const FORMS_FEATURES = {
  enabled: formsFeaturesOverride() ?? FEATURES.forms.enabled,
};

/** Site search, resolved against its override. */
export const SEARCH_FEATURES = {
  enabled: searchFeaturesOverride() ?? FEATURES.search.enabled,
};

const override = authFeaturesOverride();
const auth = {
  enabled: override?.enabled ?? FEATURES.auth.enabled,
  password: override?.password ?? FEATURES.auth.methods.password,
  magicLink: override?.magicLink ?? FEATURES.auth.methods.magicLink,
  phoneOtp: override?.phoneOtp ?? FEATURES.auth.methods.phoneOtp,
  accessControl: override?.accessControl ?? FEATURES.auth.accessControl,
  oauth: (override?.oauth ?? FEATURES.auth.methods.oauth) as readonly OAuthProvider[],
};

/**
 * Sub-flags resolved against the master switch (and the E2E override above),
 * so consumers never have to check both.
 */
export const AUTH_FEATURES = {
  enabled: auth.enabled,
  password: auth.enabled && auth.password,
  magicLink: auth.enabled && auth.magicLink,
  phoneOtp: auth.enabled && auth.phoneOtp,
  /** In button order (`OAUTH_PROVIDERS`). */
  oauth: auth.enabled ? OAUTH_PROVIDERS.filter((provider) => auth.oauth.includes(provider)) : ([] as readonly OAuthProvider[]),
  emailConfirmation: auth.enabled && FEATURES.auth.emailConfirmation,
  accessControl: auth.enabled && auth.accessControl,
};

/** The newsletter, resolved: its switch and override. Needs no auth (signed-in users get the profile switch too). */
export const NEWSLETTER_FEATURES = {
  enabled: newsletterOverride() ?? FEATURES.newsletter.enabled,
};

// workflow-example:begin
/**
 * The example workflow, resolved: its switch (and override) and end-user auth,
 * which it needs (requests belong to signed-in users).
 */
export const WORKFLOW_EXAMPLE_FEATURES = {
  enabled: AUTH_FEATURES.enabled && (workflowExampleOverride() ?? FEATURES.workflowExample.enabled),
};
// workflow-example:end
