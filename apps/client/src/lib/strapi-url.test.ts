import { afterEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_STRAPI_PUBLIC_URL, strapiPublicUrl } from './strapi-url'
import { normalizeStrapiUrl } from './utils/url'

describe("Strapi's public URL in the browser", () => {
  afterEach(() => {
    delete (globalThis as { __APP_CONFIG__?: unknown }).__APP_CONFIG__
    vi.unstubAllGlobals()
  })

  it('comes from /app-config, not from the build', () => {
    vi.stubGlobal('window', globalThis)
    ;(globalThis as { __APP_CONFIG__?: unknown }).__APP_CONFIG__ = { PUBLIC_STRAPI_URL: 'https://cms.example.com/strapi' }
    expect(strapiPublicUrl()).toBe('https://cms.example.com/strapi')
    expect(normalizeStrapiUrl('/uploads/a.png')).toBe('https://cms.example.com/strapi/uploads/a.png')
    expect(normalizeStrapiUrl('https://bucket.example/a.png')).toBe('https://bucket.example/a.png')
  })

  it('falls back to a local Strapi without a setting', () => {
    vi.stubGlobal('window', globalThis)
    expect(strapiPublicUrl()).toBe(DEFAULT_STRAPI_PUBLIC_URL)
  })
})

describe("Strapi's public URL on the server", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('is read from the environment', () => {
    vi.stubGlobal('window', undefined)
    vi.stubEnv('STRAPI_PUBLIC_URL', 'http://localhost/strapi')
    expect(strapiPublicUrl()).toBe('http://localhost/strapi')
  })
})
