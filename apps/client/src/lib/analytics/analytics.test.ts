// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { analyticsConfig, createAnalytics } from './index'
import { ga4, plausible, SCRIPT_ATTR, umami } from './providers'
import type { AnalyticsProvider } from './types'

const ALL = { preferences: true, analytics: true, marketing: true }
const NONE = { preferences: false, analytics: false, marketing: false }
const ANALYTICS_ONLY = { preferences: false, analytics: true, marketing: false }

const scripts = () => [...document.querySelectorAll(`script[${SCRIPT_ATTR}]`)] as HTMLScriptElement[]
const win = window as unknown as Record<string, unknown>

afterEach(() => {
  document.head.innerHTML = ''
  for (const key of ['plausible', 'umami', 'dataLayer']) delete win[key]
  for (const name of document.cookie.split(';').map((c) => c.trim().split('=')[0])) {
    if (name) document.cookie = `${name}=; Path=/; Max-Age=0`
  }
})

function fakeProvider() {
  return {
    name: 'plausible',
    load: vi.fn(),
    pageview: vi.fn(),
    track: vi.fn(),
    updateConsent: vi.fn(),
    unload: vi.fn(),
  } satisfies AnalyticsProvider
}

describe('createAnalytics', () => {
  it('loads nothing and sends nothing before analytics consent', () => {
    const provider = fakeProvider()
    const analytics = createAnalytics(provider, { requiresConsent: true })
    analytics.setConsent(NONE)
    analytics.pageview('https://site.test/')
    analytics.track('signup')
    analytics.setConsent({ ...NONE, marketing: true, preferences: true })
    expect(provider.load).not.toHaveBeenCalled()
    expect(provider.pageview).not.toHaveBeenCalled()
    expect(provider.track).not.toHaveBeenCalled()
  })

  it('loads on consent, counts the page it was given on, and unloads on withdrawal', () => {
    const provider = fakeProvider()
    const analytics = createAnalytics(provider, { requiresConsent: true })
    analytics.setConsent(NONE)
    analytics.pageview('https://site.test/about', 'About')
    analytics.setConsent(ANALYTICS_ONLY)
    expect(provider.load).toHaveBeenCalledTimes(1)
    expect(provider.pageview).toHaveBeenCalledWith('https://site.test/about', 'About')

    analytics.track('cta', { place: 'hero' })
    expect(provider.track).toHaveBeenCalledWith('cta', { place: 'hero' })

    analytics.setConsent(ALL)
    expect(provider.updateConsent).toHaveBeenCalledWith(ALL)

    analytics.setConsent(NONE)
    expect(provider.unload).toHaveBeenCalledTimes(1)
    analytics.pageview('https://site.test/next')
    expect(provider.pageview).toHaveBeenCalledTimes(1)
  })

  it('loads at once when consent is not managed or not required', () => {
    const unmanaged = fakeProvider()
    createAnalytics(unmanaged, { requiresConsent: true }).setConsent(null)
    expect(unmanaged.load).toHaveBeenCalled()

    const exempt = fakeProvider()
    createAnalytics(exempt, { requiresConsent: false }).setConsent(NONE)
    expect(exempt.load).toHaveBeenCalled()
  })
})

describe('analyticsConfig', () => {
  it('defaults to no provider and consent required', () => {
    expect(analyticsConfig({})).toMatchObject({ provider: 'none', requiresConsent: true })
    expect(analyticsConfig({ ANALYTICS_PROVIDER: 'matomo' }).provider).toBe('none')
    expect(analyticsConfig({ ANALYTICS_PROVIDER: 'ga4', ANALYTICS_REQUIRES_CONSENT: false })).toMatchObject({ provider: 'ga4', requiresConsent: false })
  })
})

describe('Plausible', () => {
  it('injects its script only after consent, and removes it on withdrawal', () => {
    const analytics = createAnalytics(plausible({ provider: 'plausible', domain: 'site.test', requiresConsent: true }), { requiresConsent: true })
    analytics.pageview('https://site.test/')
    expect(scripts()).toHaveLength(0)
    expect(win.plausible).toBeUndefined()

    analytics.setConsent(ANALYTICS_ONLY)
    const [script] = scripts()
    expect(script?.src).toBe('https://plausible.io/js/script.manual.js')
    expect(script?.getAttribute('data-domain')).toBe('site.test')
    // Queued for the script: the page consent was given on.
    expect((win.plausible as { q: unknown[] }).q).toEqual([['pageview', { u: 'https://site.test/' }]])

    analytics.setConsent(NONE)
    expect(scripts()).toHaveLength(0)
    expect(win.plausible).toBeUndefined()
  })
})

describe('Umami', () => {
  it('loads with automatic tracking off, after consent only', () => {
    const analytics = createAnalytics(
      umami({ provider: 'umami', scriptUrl: 'https://umami.site.test/script.js', siteId: 'site-id', requiresConsent: true }),
      { requiresConsent: true },
    )
    analytics.setConsent(NONE)
    expect(scripts()).toHaveLength(0)
    analytics.setConsent(ANALYTICS_ONLY)
    const [script] = scripts()
    expect(script?.getAttribute('data-website-id')).toBe('site-id')
    expect(script?.getAttribute('data-auto-track')).toBe('false')
  })
})

describe('GA4', () => {
  const config = { provider: 'ga4' as const, siteId: 'G-TEST123', requiresConsent: true }
  const dataLayer = () => ((win.dataLayer as IArguments[]) ?? []).map((args) => [...args])

  it('sets Consent Mode defaults to denied and loads gtag only after analytics consent', () => {
    const analytics = createAnalytics(ga4(config), { requiresConsent: true })
    analytics.setConsent(NONE)
    expect(scripts()).toHaveLength(0)
    expect(win.dataLayer).toBeUndefined()

    analytics.setConsent(ANALYTICS_ONLY)
    expect(scripts()[0]?.src).toBe('https://www.googletagmanager.com/gtag/js?id=G-TEST123')
    const calls = dataLayer()
    expect(calls[0]).toEqual([
      'consent',
      'default',
      { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', wait_for_update: 500 },
    ])
    expect(calls[1]).toEqual(['consent', 'update', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' }])
  })

  it('follows marketing for ad signals, and on withdrawal denies, disables and deletes _ga cookies', () => {
    const analytics = createAnalytics(ga4(config), { requiresConsent: true })
    analytics.setConsent(ANALYTICS_ONLY)
    analytics.setConsent(ALL)
    expect(dataLayer().at(-1)).toEqual(['consent', 'update', { analytics_storage: 'granted', ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' }])

    document.cookie = '_ga=GA1.1.1; Path=/'
    document.cookie = '_ga_TEST123=GS1.1; Path=/'
    document.cookie = 'cms_locale=fr; Path=/'
    analytics.setConsent(NONE)
    expect(dataLayer().at(-1)?.[2]).toMatchObject({ analytics_storage: 'denied' })
    expect(win['ga-disable-G-TEST123']).toBe(true)
    expect(scripts()).toHaveLength(0)
    expect(document.cookie).not.toMatch(/_ga/)
    expect(document.cookie).toContain('cms_locale=fr')
  })
})
