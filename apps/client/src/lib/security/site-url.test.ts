import { describe, expect, it } from 'vitest'

import { checkSiteUrl } from './site-url'

describe('checkSiteUrl (security audit L5)', () => {
  it('refuses to start in production without an absolute SITE_URL', () => {
    expect(() => checkSiteUrl({ NODE_ENV: 'production' })).toThrow(/SITE_URL/)
    expect(() => checkSiteUrl({ NODE_ENV: 'production', SITE_URL: '  ' })).toThrow(/SITE_URL/)
    expect(() => checkSiteUrl({ NODE_ENV: 'production', SITE_URL: 'example.com' })).toThrow(/absolute/)
    expect(() => checkSiteUrl({ NODE_ENV: 'production', SITE_URL: 'ftp://example.com' })).toThrow(/absolute/)
  })

  it('accepts an http(s) origin, and anything outside production', () => {
    expect(() => checkSiteUrl({ NODE_ENV: 'production', SITE_URL: 'https://example.com/' })).not.toThrow()
    expect(() => checkSiteUrl({ NODE_ENV: 'development' })).not.toThrow()
    expect(() => checkSiteUrl({})).not.toThrow()
  })
})
