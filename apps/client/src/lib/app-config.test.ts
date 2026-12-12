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
})
