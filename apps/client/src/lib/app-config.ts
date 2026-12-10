/**
 * What the browser needs at runtime, served by SSR as /app-config (a script
 * that sets window.__APP_CONFIG__) instead of baked into the bundle: the same
 * image runs in every environment, and the platform gives each its own DSN
 * (PUBLIC_SENTRY_DSN, PUBLIC_SENTRY_ENVIRONMENT, its Secret `glitchtip`). The
 * DSN is public by design: it can only send events.
 */
import { indexingEnabled } from './seo/indexing'

export interface AppConfig {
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
  return {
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

export function appConfigScript(config: AppConfig): string {
  // JSON in a script: "<" escaped so a value can never close the tag.
  return `window.__APP_CONFIG__=${JSON.stringify(config).replace(/</g, '\\u003c')};`
}

export function runtimeConfig(): AppConfig {
  return (globalThis as { __APP_CONFIG__?: AppConfig }).__APP_CONFIG__ ?? {}
}
