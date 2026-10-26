import { describe, expect, it } from 'vitest'

import { appConfigScript, publicConfig } from './app-config'

describe('app config', () => {
  it('gives the browser only the public error-tracking settings', () => {
    expect(
      publicConfig({
        PUBLIC_SENTRY_DSN: 'https://k@example.com/9',
        PUBLIC_SENTRY_ENVIRONMENT: 'staging',
        APP_VERSION: 'abcd1234',
        SENTRY_DSN: 'https://k@example.com/9',
        APP_KEYS: 'secret',
      }),
    ).toEqual({
      PUBLIC_SENTRY_DSN: 'https://k@example.com/9',
      PUBLIC_SENTRY_ENVIRONMENT: 'staging',
      PUBLIC_SENTRY_RELEASE: 'abcd1234',
    })
  })

  it('cannot close its script tag', () => {
    expect(appConfigScript({ PUBLIC_SENTRY_ENVIRONMENT: '</script><script>x' })).not.toContain('</script>')
  })
})
