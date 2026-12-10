import { describe, expect, it } from 'vitest'

import { publicConfig } from '@/lib/app-config'

import { indexingEnabled, isPrivatePath, robotsTxt } from './indexing'
import { siteRobotsMeta } from './site-indexing'

describe('indexingEnabled', () => {
  it('is on only with SITE_INDEXING=true and a SITE_URL', () => {
    expect(indexingEnabled({ SITE_INDEXING: 'true', SITE_URL: 'https://www.example.com' })).toBe(true)
    expect(indexingEnabled({ SITE_INDEXING: '1', SITE_URL: 'https://www.example.com' })).toBe(true)
    expect(indexingEnabled({ SITE_INDEXING: ' TRUE ', SITE_URL: 'https://www.example.com' })).toBe(true)
  })

  it('is off by default, without SITE_URL, and for any other value', () => {
    expect(indexingEnabled({})).toBe(false)
    expect(indexingEnabled({ NODE_ENV: 'production', SITE_URL: 'https://www.example.com' })).toBe(false)
    expect(indexingEnabled({ SITE_INDEXING: 'true' })).toBe(false)
    expect(indexingEnabled({ SITE_INDEXING: 'true', SITE_URL: ' ' })).toBe(false)
    expect(indexingEnabled({ SITE_INDEXING: 'false', SITE_URL: 'https://www.example.com' })).toBe(false)
    expect(indexingEnabled({ SITE_INDEXING: 'yes', SITE_URL: 'https://www.example.com' })).toBe(false)
  })

  it('reaches the browser through the runtime config', () => {
    expect(publicConfig({ SITE_INDEXING: 'true', SITE_URL: 'https://www.example.com' }).PUBLIC_SITE_INDEXING).toBe(true)
    expect(publicConfig({}).PUBLIC_SITE_INDEXING).toBeUndefined()
  })
})

describe('robotsTxt', () => {
  it('disallows everything when indexing is off, with no sitemap', () => {
    const body = robotsTxt({ indexing: false, origin: 'https://staging.example.com' })
    expect(body).toMatch(/^User-agent: \*\nDisallow: \/$/m)
    expect(body).not.toContain('Sitemap:')
    expect(body).not.toContain('Allow: /\n')
  })

  it('allows all but the private paths in production, and points to the sitemap', () => {
    const body = robotsTxt({ indexing: true, origin: 'https://www.example.com/' })
    const lines = body.split('\n')
    expect(lines).toContain('Allow: /')
    for (const path of ['/auth', '/account', '/requests', '/api']) {
      expect(lines).toContain(`Disallow: ${path}$`)
      expect(lines).toContain(`Disallow: ${path}/`)
    }
    expect(lines).not.toContain('Disallow: /')
    expect(lines).toContain('Sitemap: https://www.example.com/sitemap.xml')
  })
})

describe('isPrivatePath', () => {
  it('matches the private paths and their subtrees only', () => {
    expect(isPrivatePath('/auth')).toBe(true)
    expect(isPrivatePath('/auth/sign-in')).toBe(true)
    expect(isPrivatePath('/requests/abc')).toBe(true)
    expect(isPrivatePath('/api/preview')).toBe(true)
    expect(isPrivatePath('/authors')).toBe(false)
    expect(isPrivatePath('/about')).toBe(false)
  })
})

describe('siteRobotsMeta', () => {
  it('adds noindex to every page while indexing is off', () => {
    expect(siteRobotsMeta(false)).toEqual([{ name: 'robots', content: 'noindex' }])
    expect(siteRobotsMeta(true)).toEqual([])
  })
})
