import type { ConsentChoices } from '@/lib/consent/cookie'

export type AnalyticsProviderName = 'plausible' | 'umami' | 'ga4' | 'none'

export type EventProps = Record<string, string | number | boolean>

export interface AnalyticsConfig {
  provider: AnalyticsProviderName
  /** The provider's script (self-hosted Plausible or Umami, a proxy); each has a default but Umami's. */
  scriptUrl?: string
  /** Plausible: the site's domain as registered in Plausible (data-domain). */
  domain?: string
  /** Umami: the website id; GA4: the measurement id (G-XXXXXXX). */
  siteId?: string
  /** Load only with analytics consent (default). False: cookieless providers load at once. */
  requiresConsent: boolean
}

/**
 * One analytics service. The manager (lib/analytics/index.ts) calls `load`
 * only once analytics is allowed, and `unload` when it is withdrawn; a
 * provider never loads itself.
 */
export interface AnalyticsProvider {
  readonly name: Exclude<AnalyticsProviderName, 'none'>
  /** Injects the script. Calls made before it has loaded are queued by the provider's own stub. */
  load(doc: Document, choices: ConsentChoices): void
  pageview(url: string, title?: string): void
  track(event: string, props?: EventProps): void
  /** Consent changed while loaded (GA4 Consent Mode: ad signals follow marketing). */
  updateConsent?(choices: ConsentChoices): void
  /** Withdrawn: stop sending, remove the script and delete the provider's cookies. */
  unload(doc: Document): void
}
