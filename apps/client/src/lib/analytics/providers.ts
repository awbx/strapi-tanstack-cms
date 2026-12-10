/*
 * The analytics providers: Plausible and Umami (cookieless, self-hostable)
 * and Google Analytics 4 (cookies, Consent Mode v2). Each injects its script
 * only when the manager calls `load`, marked `data-analytics-provider` so it
 * can be found and removed.
 */
import { deleteCookies } from '@/lib/consent/delete-cookies'
import type { ConsentChoices } from '@/lib/consent/cookie'
import type { AnalyticsConfig, AnalyticsProvider, EventProps } from './types'

export const SCRIPT_ATTR = 'data-analytics-provider'

type Win = Window & Record<string, unknown>
const win = () => window as unknown as Win

function injectScript(doc: Document, name: string, src: string, attrs: Record<string, string> = {}) {
  if (doc.querySelector(`script[${SCRIPT_ATTR}="${name}"]`)) return
  const script = doc.createElement('script')
  script.async = true
  script.src = src
  script.setAttribute(SCRIPT_ATTR, name)
  for (const [key, value] of Object.entries(attrs)) script.setAttribute(key, value)
  doc.head.appendChild(script)
}

function removeScript(doc: Document, name: string) {
  doc.querySelectorAll(`script[${SCRIPT_ATTR}="${name}"]`).forEach((script) => script.remove())
}

// ─── Plausible ────────────────────────────────────────────────────────────────

export const PLAUSIBLE_DEFAULT_SCRIPT = 'https://plausible.io/js/script.manual.js'

/**
 * Plausible in manual mode (script.manual.js): the manager sends each
 * pageview on route changes. No cookies, no local storage.
 */
export function plausible(config: AnalyticsConfig): AnalyticsProvider {
  type Fn = ((event: string, options?: { u?: string; props?: EventProps }) => void) & { q?: unknown[] }
  let enabled = false
  const call: Fn = (...args) => {
    if (!enabled) return
    const w = win()
    if (typeof w.plausible !== 'function') {
      // Plausible's stub: queues calls until the script replaces it (and replays `q`).
      const stub: Fn = (...a) => {
        ;(stub.q = stub.q || []).push(a)
      }
      w.plausible = stub
    }
    ;(w.plausible as Fn)(...args)
  }
  return {
    name: 'plausible',
    load(doc) {
      enabled = true
      injectScript(doc, 'plausible', config.scriptUrl || PLAUSIBLE_DEFAULT_SCRIPT, config.domain ? { 'data-domain': config.domain } : {})
    },
    pageview(url) {
      call('pageview', { u: url })
    },
    track(event, props) {
      call(event, props ? { props } : undefined)
    },
    unload(doc) {
      enabled = false
      removeScript(doc, 'plausible')
      delete win().plausible
    },
  }
}

// ─── Umami ────────────────────────────────────────────────────────────────────

/**
 * Umami with automatic tracking off (data-auto-track="false"): the manager
 * sends each pageview. No cookies. Needs ANALYTICS_SCRIPT_URL (the Umami
 * instance's script.js) and ANALYTICS_SITE_ID (the website id).
 */
export function umami(config: AnalyticsConfig): AnalyticsProvider {
  type Umami = { track: (event?: string | ((props: Record<string, unknown>) => Record<string, unknown>), data?: EventProps) => void }
  let enabled = false
  const queue: Array<(u: Umami) => void> = []
  const run = (fn: (u: Umami) => void) => {
    if (!enabled) return
    const u = win().umami as Umami | undefined
    if (u) fn(u)
    else queue.push(fn)
  }
  return {
    name: 'umami',
    load(doc) {
      enabled = true
      if (!config.scriptUrl || !config.siteId) return
      injectScript(doc, 'umami', config.scriptUrl, { 'data-website-id': config.siteId, 'data-auto-track': 'false', defer: '' })
      const script = doc.querySelector(`script[${SCRIPT_ATTR}="umami"]`)
      script?.addEventListener('load', () => {
        const u = win().umami as Umami | undefined
        while (u && enabled && queue.length) queue.shift()!(u)
      })
    },
    pageview(url, title) {
      run((u) => u.track((props) => ({ ...props, url, ...(title ? { title } : {}) })))
    },
    track(event, props) {
      run((u) => u.track(event, props))
    },
    unload(doc) {
      enabled = false
      queue.length = 0
      removeScript(doc, 'umami')
      delete win().umami
    },
  }
}

// ─── Google Analytics 4 ───────────────────────────────────────────────────────

export const GA4_DEFAULT_SCRIPT = 'https://www.googletagmanager.com/gtag/js'

/** GA4's cookies: _ga, _ga_<container>, and the legacy _gid/_gat. */
export const isGaCookie = (name: string) => /^_ga($|_)|^_gid$|^_gat/.test(name)

function consentMode(choices: ConsentChoices) {
  const grant = (on: boolean) => (on ? 'granted' : 'denied')
  return {
    analytics_storage: grant(choices.analytics),
    ad_storage: grant(choices.marketing),
    ad_user_data: grant(choices.marketing),
    ad_personalization: grant(choices.marketing),
  }
}

/**
 * GA4 with Consent Mode v2: every signal is `denied` by default, then updated
 * from the visitor's choices (analytics → analytics_storage, marketing → the
 * ad signals). gtag.js itself is only fetched once analytics is allowed.
 * Withdrawing sets everything back to denied, disables the measurement id
 * (`ga-disable-<id>`), removes the script and deletes the _ga cookies.
 */
export function ga4(config: AnalyticsConfig): AnalyticsProvider {
  const id = config.siteId ?? ''
  let enabled = false
  const gtag = (...args: unknown[]) => {
    const w = win()
    w.dataLayer = (w.dataLayer as unknown[]) || []
    // gtag.js reads the `arguments` object, not an array.
    ;(function (..._a: unknown[]) {
      // eslint-disable-next-line prefer-rest-params
      ;(w.dataLayer as unknown[]).push(arguments)
    })(...args)
  }
  return {
    name: 'ga4',
    load(doc, choices) {
      if (!id) return
      enabled = true
      win()[`ga-disable-${id}`] = false
      gtag('consent', 'default', { ...consentMode({ preferences: false, analytics: false, marketing: false }), wait_for_update: 500 })
      gtag('consent', 'update', consentMode(choices))
      gtag('js', new Date())
      gtag('config', id, { send_page_view: false })
      injectScript(doc, 'ga4', `${config.scriptUrl || GA4_DEFAULT_SCRIPT}?id=${encodeURIComponent(id)}`)
    },
    updateConsent(choices) {
      if (enabled) gtag('consent', 'update', consentMode(choices))
    },
    pageview(url, title) {
      if (enabled) gtag('event', 'page_view', { page_location: new URL(url, window.location.href).href, ...(title ? { page_title: title } : {}) })
    },
    track(event, props) {
      if (enabled) gtag('event', event, props ?? {})
    },
    unload(doc) {
      if (!enabled) return
      gtag('consent', 'update', consentMode({ preferences: false, analytics: false, marketing: false }))
      enabled = false
      win()[`ga-disable-${id}`] = true
      removeScript(doc, 'ga4')
      deleteCookies(isGaCookie, doc)
    },
  }
}

export function createProvider(config: AnalyticsConfig): AnalyticsProvider | null {
  switch (config.provider) {
    case 'plausible':
      return plausible(config)
    case 'umami':
      return config.scriptUrl && config.siteId ? umami(config) : null
    case 'ga4':
      return config.siteId ? ga4(config) : null
    default:
      return null
  }
}
