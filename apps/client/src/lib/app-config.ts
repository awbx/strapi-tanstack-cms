/**
 * What the browser needs at runtime, served by SSR as /app-config (a script
 * that sets window.__APP_CONFIG__ and the feature switches) instead of baked
 * into the bundle: the same image runs in every environment. The document
 * loads it before the app's module scripts, so @cms/shared's feature
 * switches and Strapi's public URL are known when the first module runs, and
 * the browser resolves the same features the server rendered with.
 * Everything here is public: the Sentry DSN can only send events.
 */
import { FEATURE_SWITCHES_GLOBAL, featureSwitchValues, type FeatureSwitchValues } from '@cms/shared'

import { indexingEnabled } from './seo/indexing'

export interface AppConfig {
  /** Strapi as the browser reaches it (media and file URLs): STRAPI_PUBLIC_URL, read when the server starts. */
  PUBLIC_STRAPI_URL?: string
  /** The feature switches that are set (`CMS_FEATURES_*`, @cms/shared), the same the server resolves its features with. */
  FEATURES?: FeatureSwitchValues
  PUBLIC_SENTRY_DSN?: string
  PUBLIC_SENTRY_ENVIRONMENT?: string
  PUBLIC_SENTRY_RELEASE?: string
  /** Cloudflare Turnstile site key: the contact form shows the widget when set (Strapi then needs TURNSTILE_SECRET_KEY). */
  PUBLIC_TURNSTILE_SITE_KEY?: string
  /** Search engines may index the site (lib/seo/indexing.ts); unset, every page carries `noindex`. */
  PUBLIC_SITE_INDEXING?: boolean
  /** Analytics provider (lib/analytics): plausible, umami or ga4; unset or none, no analytics. */
  ANALYTICS_PROVIDER?: string
  /** The provider's script URL (self-hosted Plausible or Umami, or a first-party proxy). */
  ANALYTICS_SCRIPT_URL?: string
  /** Plausible's data-domain. */
  ANALYTICS_DOMAIN?: string
  /** Umami's website id, or GA4's measurement id. */
  ANALYTICS_SITE_ID?: string
  /** False only with ANALYTICS_REQUIRES_CONSENT=false: the provider loads without analytics consent. */
  ANALYTICS_REQUIRES_CONSENT?: boolean
  /** CONSENT_LOG=true: the browser sends each cookie choice to the consent log (lib/consent/log.ts). */
  CONSENT_LOG?: boolean
}

type Env = Record<string, string | undefined>

export function publicConfig(env: Env): AppConfig {
  const features = featureSwitchValues(env)
  return {
    PUBLIC_STRAPI_URL: strapiPublicUrlFrom(env),
    ...(Object.keys(features).length > 0 && { FEATURES: features }),
    PUBLIC_SENTRY_DSN: env.PUBLIC_SENTRY_DSN || undefined,
    PUBLIC_SENTRY_ENVIRONMENT: env.PUBLIC_SENTRY_ENVIRONMENT || undefined,
    // The image's version (CI's commit), the release its source maps belong to.
    PUBLIC_SENTRY_RELEASE: env.APP_VERSION || undefined,
    PUBLIC_TURNSTILE_SITE_KEY: env.PUBLIC_TURNSTILE_SITE_KEY || undefined,
    PUBLIC_SITE_INDEXING: indexingEnabled(env) || undefined,
    ...analyticsEnv(env),
    CONSENT_LOG: env.CONSENT_LOG === 'true' || undefined,
  }
}

function analyticsEnv(env: Env): Partial<AppConfig> {
  const provider = env.ANALYTICS_PROVIDER?.trim().toLowerCase()
  if (!provider || provider === 'none') return {}
  return {
    ANALYTICS_PROVIDER: provider,
    ANALYTICS_SCRIPT_URL: env.ANALYTICS_SCRIPT_URL || undefined,
    ANALYTICS_DOMAIN: env.ANALYTICS_DOMAIN || undefined,
    ANALYTICS_SITE_ID: env.ANALYTICS_SITE_ID || undefined,
    // On unless explicitly "false".
    ANALYTICS_REQUIRES_CONSENT: env.ANALYTICS_REQUIRES_CONSENT?.trim().toLowerCase() === 'false' ? false : undefined,
  }
}

/**
 * Strapi's public URL from the server's environment: STRAPI_PUBLIC_URL, or
 * VITE_STRAPI_URL (the older name, still read at run time). Unset: undefined.
 */
export function strapiPublicUrlFrom(env: Env): string | undefined {
  return (env.STRAPI_PUBLIC_URL || env.VITE_STRAPI_URL)?.trim().replace(/\/+$/, '') || undefined
}

const json = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')

export function appConfigScript(config: AppConfig): string {
  // JSON in a script: "<" escaped so a value can never close the tag.
  return `window.__APP_CONFIG__=${json(config)};window.${FEATURE_SWITCHES_GLOBAL}=${json(config.FEATURES ?? {})};`
}

export function runtimeConfig(): AppConfig {
  return (globalThis as { __APP_CONFIG__?: AppConfig }).__APP_CONFIG__ ?? {}
}
