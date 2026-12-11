import { describe, expect, it } from 'vitest'

import { analyticsPageUrl } from './page-url'

const origin = 'https://site.test'

describe('analyticsPageUrl (security audit L2)', () => {
  it('sends the path, without the query or fragment', () => {
    expect(analyticsPageUrl('/articles/hello?q=private+search#top', origin)).toBe('https://site.test/articles/hello')
    expect(analyticsPageUrl('https://site.test/search?q=my+name', origin)).toBe('https://site.test/search')
  })

  it('keeps the campaign parameters (utm_*)', () => {
    expect(analyticsPageUrl('/?utm_source=mail&ref=x&utm_campaign=winter', origin)).toBe(
      'https://site.test/?utm_source=mail&utm_campaign=winter',
    )
  })

  it('never sends a token: auth and newsletter pages lose their whole query', () => {
    expect(analyticsPageUrl('/auth/reset-password?code=secret&utm_source=mail', origin)).toBe('https://site.test/auth/reset-password')
    expect(analyticsPageUrl('/auth/magic-link?token=secret&callbackURL=%2F', origin)).toBe('https://site.test/auth/magic-link')
    expect(analyticsPageUrl('/newsletter/unsubscribe?token=secret&utm_source=x', origin)).toBe('https://site.test/newsletter/unsubscribe')
    expect(analyticsPageUrl('/pt-BR/newsletter/confirm?token=secret', origin)).toBe('https://site.test/pt-BR/newsletter/confirm')
  })
})
