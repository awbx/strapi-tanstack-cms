/*
 * Provider-agnostic analytics: `pageview` on every route change (wired in
 * components/consent/analytics-tracker.tsx from the router's events) and
 * `track(event, props)` anywhere. The provider (ANALYTICS_PROVIDER, served by
 * /app-config) is loaded only when analytics is allowed: with consent, or
 * always when ANALYTICS_REQUIRES_CONSENT=false or consent is not managed.
 * Withdrawing consent unloads it at once (no reload).
 *
 * Nothing is sent, queued or loaded before that: calls are dropped.
 */
import type { AppConfig } from '@/lib/app-config'
import type { ConsentChoices } from '@/lib/consent/cookie'
import { createProvider } from './providers'
import type { AnalyticsConfig, AnalyticsProvider, AnalyticsProviderName, EventProps } from './types'

export type { AnalyticsConfig, AnalyticsProvider, AnalyticsProviderName, EventProps } from './types'

const PROVIDERS: readonly AnalyticsProviderName[] = ['plausible', 'umami', 'ga4', 'none']

/** The browser's analytics settings, from /app-config. */
export function analyticsConfig(config: AppConfig): AnalyticsConfig {
  const provider = PROVIDERS.includes(config.ANALYTICS_PROVIDER as AnalyticsProviderName)
    ? (config.ANALYTICS_PROVIDER as AnalyticsProviderName)
    : 'none'
  return {
    provider,
    scriptUrl: config.ANALYTICS_SCRIPT_URL,
    domain: config.ANALYTICS_DOMAIN,
    siteId: config.ANALYTICS_SITE_ID,
    requiresConsent: config.ANALYTICS_REQUIRES_CONSENT !== false,
  }
}

export interface Analytics {
  /**
   * The consent in force: `null` when consent is not managed (feature off,
   * banner disabled), so the provider loads if configured.
   */
  setConsent(choices: ConsentChoices | null): void
  pageview(url: string, title?: string): void
  track(event: string, props?: EventProps): void
  readonly loaded: boolean
}

export function createAnalytics(
  provider: AnalyticsProvider | null,
  { requiresConsent, doc = typeof document === 'undefined' ? undefined : document }: { requiresConsent: boolean; doc?: Document },
): Analytics {
  let loaded = false
  let lastPage: { url: string; title?: string } | null = null
  return {
    get loaded() {
      return loaded
    },
    setConsent(choices) {
      if (!provider || !doc) return
      const allowed = choices === null || !requiresConsent || choices.analytics
      const effective = choices ?? { preferences: true, analytics: true, marketing: true }
      if (allowed && !loaded) {
        loaded = true
        provider.load(doc, effective)
        // The page the visitor consented on counts too.
        if (lastPage) provider.pageview(lastPage.url, lastPage.title)
      } else if (!allowed && loaded) {
        loaded = false
        provider.unload(doc)
      } else if (loaded) {
        provider.updateConsent?.(effective)
      }
    },
    pageview(url, title) {
      lastPage = { url, title }
      if (loaded) provider?.pageview(url, title)
    },
    track(event, props) {
      if (loaded) provider?.track(event, props)
    },
  }
}

let instance: Analytics | null = null

/** The page's analytics (browser only), configured from /app-config. */
export function getAnalytics(config: AppConfig): Analytics {
  if (!instance) {
    const settings = analyticsConfig(config)
    instance = createAnalytics(createProvider(settings), { requiresConsent: settings.requiresConsent })
  }
  return instance
}

/** Sends an event, if analytics is loaded (allowed and configured). */
export function track(event: string, props?: EventProps) {
  instance?.track(event, props)
}
