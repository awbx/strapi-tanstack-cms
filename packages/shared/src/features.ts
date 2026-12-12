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
 * The switches that override `FEATURES` without a code change, read at run
 * time: by Strapi when it starts, by the client's server when it starts, and
 * by the browser from what that server sends it (the client's /app-config,
 * which sets `FEATURE_SWITCHES_GLOBAL` before the app's modules run). Nothing
 * is read at build time, so one image serves every configuration.
 */
export const FEATURE_SWITCHES = [
  'CMS_FEATURES_AUTH',
  'CMS_FEATURES_CONSENT',
  'CMS_FEATURES_NEWSLETTER',
  'CMS_FEATURES_WORKFLOW_EXAMPLE', // workflow-example
  'CMS_FEATURES_SEARCH',
  'CMS_FEATURES_FORMS',
] as const;
export type FeatureSwitch = (typeof FEATURE_SWITCHES)[number];
/** Switch values as found in the environment (only the ones that are set). */
export type FeatureSwitchValues = Partial<Record<FeatureSwitch, string>>;

/** The global the browser reads its switches from (set by the client's /app-config script). */
export const FEATURE_SWITCHES_GLOBAL = '__CMS_FEATURES__';

/** The feature switches set in `env`, and nothing else (what the browser may be sent). */
export function featureSwitchValues(env: Record<string, string | undefined>): FeatureSwitchValues {
  const values: FeatureSwitchValues = {};
  for (const name of FEATURE_SWITCHES) {
    const value = env[name]?.trim();
    if (value) values[name] = value;
  }
  return values;
}

/**
 * The switches this process runs with: the browser's from the global its
 * server set, a server's from its environment. A browser page without the
 * global (no /app-config) gets none: `FEATURES` decides.
 */
export function runtimeFeatureSwitches(): FeatureSwitchValues {
  const browser = (globalThis as Record<string, unknown>)[FEATURE_SWITCHES_GLOBAL];
  if (browser && typeof browser === 'object') return featureSwitchValues(browser as Record<string, string | undefined>);
  try {
    return featureSwitchValues(process.env);
  } catch {
    // A browser has no `process`.
    return {};
  }
}

/**
 * `CMS_FEATURES_AUTH`, read only when set (unset, `FEATURES` alone decides):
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
 * Strapi and the client's server read it when they start, so the same value
 * must reach both (docker-compose.yml passes it to both containers).
 */
export function authFeaturesOverride(switches: FeatureSwitchValues = runtimeFeatureSwitches()): AuthOverride | undefined {
  return parseAuthOverride(switches.CMS_FEATURES_AUTH);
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

/** An on/off switch: `1`/`true` on, `0`/`false` off, anything else (unset) no override. */
export function parseSwitch(value: string | undefined): boolean | undefined {
  const raw = value?.trim();
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  return undefined;
}

/** The auth switches as consumers read them: sub-flags already resolved against the master switch. */
export interface AuthFeatures {
  enabled: boolean;
  password: boolean;
  magicLink: boolean;
  phoneOtp: boolean;
  /** In button order (`OAUTH_PROVIDERS`). */
  oauth: readonly OAuthProvider[];
  emailConfirmation: boolean;
  accessControl: boolean;
}

/** Every feature, resolved: `FEATURES` with the switches that are set applied over it. */
export interface ResolvedFeatures {
  auth: AuthFeatures;
  consent: { enabled: boolean };
  newsletter: { enabled: boolean };
  workflowExample: { enabled: boolean }; // workflow-example
  search: { enabled: boolean };
  forms: { enabled: boolean };
}

/**
 * `FEATURES` resolved against the switches (`CMS_FEATURES_*`). Pure: the
 * server and the browser call it with the same values, so a page renders the
 * same features on both sides (SSR and hydration agree).
 */
export function resolveFeatures(switches: FeatureSwitchValues = {}): ResolvedFeatures {
  const override = parseAuthOverride(switches.CMS_FEATURES_AUTH);
  const enabled = override?.enabled ?? FEATURES.auth.enabled;
  const methods = {
    password: override?.password ?? FEATURES.auth.methods.password,
    magicLink: override?.magicLink ?? FEATURES.auth.methods.magicLink,
    phoneOtp: override?.phoneOtp ?? FEATURES.auth.methods.phoneOtp,
    accessControl: override?.accessControl ?? FEATURES.auth.accessControl,
    oauth: (override?.oauth ?? FEATURES.auth.methods.oauth) as readonly OAuthProvider[],
  };
  const auth: AuthFeatures = {
    enabled,
    password: enabled && methods.password,
    magicLink: enabled && methods.magicLink,
    phoneOtp: enabled && methods.phoneOtp,
    oauth: enabled ? OAUTH_PROVIDERS.filter((provider) => methods.oauth.includes(provider)) : [],
    emailConfirmation: enabled && FEATURES.auth.emailConfirmation,
    accessControl: enabled && methods.accessControl,
  };
  return {
    auth,
    consent: { enabled: parseSwitch(switches.CMS_FEATURES_CONSENT) ?? FEATURES.consent.enabled },
    // Needs no auth (signed-in users get the profile switch too).
    newsletter: { enabled: parseSwitch(switches.CMS_FEATURES_NEWSLETTER) ?? FEATURES.newsletter.enabled },
    // Requests belong to signed-in users: needs end-user auth.
    workflowExample: { enabled: auth.enabled && (parseSwitch(switches.CMS_FEATURES_WORKFLOW_EXAMPLE) ?? FEATURES.workflowExample.enabled) }, // workflow-example
    search: { enabled: parseSwitch(switches.CMS_FEATURES_SEARCH) ?? FEATURES.search.enabled },
    forms: { enabled: parseSwitch(switches.CMS_FEATURES_FORMS) ?? FEATURES.forms.enabled },
  };
}

/** The features of this process, resolved once when the module loads (see `runtimeFeatureSwitches`). */
const RESOLVED = resolveFeatures(runtimeFeatureSwitches());

/** Cookie consent, resolved against its switch (`CMS_FEATURES_CONSENT`). */
export const CONSENT_FEATURES = RESOLVED.consent;

/** The form builder, resolved against its switch (`CMS_FEATURES_FORMS`). */
export const FORMS_FEATURES = RESOLVED.forms;

/** Site search, resolved against its switch (`CMS_FEATURES_SEARCH`). */
export const SEARCH_FEATURES = RESOLVED.search;

/**
 * End-user auth: sub-flags resolved against the master switch (and
 * `CMS_FEATURES_AUTH`), so consumers never have to check both.
 */
export const AUTH_FEATURES = RESOLVED.auth;

/** The newsletter, resolved against its switch (`CMS_FEATURES_NEWSLETTER`). */
export const NEWSLETTER_FEATURES = RESOLVED.newsletter;

// workflow-example:begin
/**
 * The example workflow, resolved: its switch (`CMS_FEATURES_WORKFLOW_EXAMPLE`)
 * and end-user auth, which it needs (requests belong to signed-in users).
 */
export const WORKFLOW_EXAMPLE_FEATURES = RESOLVED.workflowExample;
// workflow-example:end
