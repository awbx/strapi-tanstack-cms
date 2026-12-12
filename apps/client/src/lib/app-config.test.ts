import { FEATURE_SWITCHES_GLOBAL, resolveFeatures } from '@cms/shared'
import { describe, expect, it } from 'vitest'

import { appConfigScript, publicConfig } from './app-config'

describe('app config', () => {
  it('gives the browser only the public error-tracking settings', () => {
    expect(
      publicConfig({
        PUBLIC_SENTRY_DSN: 'https://k@glitchtip.example.com/9',
        PUBLIC_SENTRY_ENVIRONMENT: 'staging',
        APP_VERSION: 'abcd1234',
        SENTRY_DSN: 'https://k@glitchtip.example.com/9',
        APP_KEYS: 'secret',
      }),
    ).toEqual({
      PUBLIC_SENTRY_DSN: 'https://k@glitchtip.example.com/9',
      PUBLIC_SENTRY_ENVIRONMENT: 'staging',
      PUBLIC_SENTRY_RELEASE: 'abcd1234',
    })
  })

  it('gives the browser the analytics provider, consent required unless turned off', () => {
    expect(publicConfig({ ANALYTICS_PROVIDER: 'none', ANALYTICS_SITE_ID: 'x' })).toEqual({})
    expect(
      publicConfig({ ANALYTICS_PROVIDER: 'Plausible', ANALYTICS_DOMAIN: 'acme.test', ANALYTICS_SCRIPT_URL: 'https://p.acme.test/js/script.manual.js' }),
    ).toEqual({ ANALYTICS_PROVIDER: 'plausible', ANALYTICS_DOMAIN: 'acme.test', ANALYTICS_SCRIPT_URL: 'https://p.acme.test/js/script.manual.js' })
    expect(publicConfig({ ANALYTICS_PROVIDER: 'ga4', ANALYTICS_SITE_ID: 'G-1', ANALYTICS_REQUIRES_CONSENT: 'false' })).toMatchObject({
      ANALYTICS_REQUIRES_CONSENT: false,
    })
    expect(publicConfig({ CONSENT_LOG: 'true' })).toEqual({ CONSENT_LOG: true })
  })

  it('cannot close its script tag', () => {
    expect(appConfigScript({ PUBLIC_SENTRY_ENVIRONMENT: '</script><script>x' })).not.toContain('</script>')
  })

  it("gives the browser Strapi's public URL, read at run time", () => {
    expect(publicConfig({ STRAPI_PUBLIC_URL: 'https://cms.example.com/strapi/' }).PUBLIC_STRAPI_URL).toBe('https://cms.example.com/strapi')
    // The older name still works.
    expect(publicConfig({ VITE_STRAPI_URL: 'http://localhost:1337' }).PUBLIC_STRAPI_URL).toBe('http://localhost:1337')
    expect(publicConfig({ STRAPI_PUBLIC_URL: 'https://a.example', VITE_STRAPI_URL: 'https://b.example' }).PUBLIC_STRAPI_URL).toBe('https://a.example')
    expect(publicConfig({}).PUBLIC_STRAPI_URL).toBeUndefined()
  })

  it('gives the browser the feature switches that are set, and nothing else from the environment', () => {
    const config = publicConfig({ CMS_FEATURES_SEARCH: '0', CMS_FEATURES_AUTH: 'password,google', CMS_FEATURES_FORMS: '', DATABASE_PASSWORD: 'x' })
    expect(config.FEATURES).toEqual({ CMS_FEATURES_SEARCH: '0', CMS_FEATURES_AUTH: 'password,google' })
    expect(JSON.stringify(config)).not.toContain('DATABASE_PASSWORD')
    expect(publicConfig({}).FEATURES).toBeUndefined()
  })

  it('sets the switches where @cms/shared reads them in the browser', () => {
    const script = appConfigScript(publicConfig({ CMS_FEATURES_SEARCH: '0', STRAPI_PUBLIC_URL: 'http://localhost/strapi' }))
    const window: Record<string, unknown> = {}
    new Function('window', script)(window)
    expect(window[FEATURE_SWITCHES_GLOBAL]).toEqual({ CMS_FEATURES_SEARCH: '0' })
    expect(window.__APP_CONFIG__).toMatchObject({ PUBLIC_STRAPI_URL: 'http://localhost/strapi' })
    // The browser resolves the same features as a server with that environment.
    expect(resolveFeatures(window[FEATURE_SWITCHES_GLOBAL] as Record<string, string>)).toEqual(resolveFeatures({ CMS_FEATURES_SEARCH: '0' }))
    expect(resolveFeatures(window[FEATURE_SWITCHES_GLOBAL] as Record<string, string>).search.enabled).toBe(false)
  })
})
