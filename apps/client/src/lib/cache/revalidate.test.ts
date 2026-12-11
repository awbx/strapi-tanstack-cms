import { describe, expect, it, vi } from 'vitest'

import { cacheSettings } from './caches.server'
import { handleRevalidate } from './revalidate'
import { createStrapiReadCache, readCacheKey } from './strapi-read-cache'

const SECRET = 'test-revalidate-secret'

const post = (headers: Record<string, string> = {}, body?: unknown) =>
  new Request('https://site.example/api/revalidate', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

describe('POST /api/revalidate', () => {
  it('purges with the secret', async () => {
    const purge = vi.fn()
    const log = vi.fn()
    const response = await handleRevalidate(post({ authorization: `Bearer ${SECRET}` }, { uid: 'api::article.article', action: 'publish' }), { secret: SECRET, purge, log })
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(purge).toHaveBeenCalledOnce()
    expect(log).toHaveBeenCalledWith('[cache] purged (publish api::article.article)')
  })

  it('purges everything for a shared section, and logs how many documents place it', async () => {
    const purge = vi.fn()
    const log = vi.fn()
    const referencedBy = [
      { uid: 'api::page.page', documentId: 'a', locale: 'en' },
      { uid: 'api::page.page', documentId: 'b', locale: 'fr' },
    ]
    const body = { uid: 'api::shared-section.shared-section', action: 'publish', referencedBy }
    await handleRevalidate(post({ authorization: `Bearer ${SECRET}` }, body), { secret: SECRET, purge, log })
    expect(purge).toHaveBeenCalledOnce()
    expect(log).toHaveBeenCalledWith('[cache] purged (publish api::shared-section.shared-section, used by 2 document(s))')
  })

  it('answers 401 without the secret or with a wrong one, and purges nothing', async () => {
    const purge = vi.fn()
    for (const headers of [{} as Record<string, string>, { authorization: 'Bearer wrong' }, { authorization: `Basic ${SECRET}` }, { authorization: `Bearer ${SECRET}x` }]) {
      const response = await handleRevalidate(post(headers), { secret: SECRET, purge })
      expect(response.status).toBe(401)
    }
    expect(purge).not.toHaveBeenCalled()
  })

  it('does not exist without REVALIDATE_SECRET, and only takes POST', async () => {
    const purge = vi.fn()
    expect((await handleRevalidate(post({ authorization: 'Bearer ' }), { secret: undefined, purge })).status).toBe(404)
    expect((await handleRevalidate(post({ authorization: 'Bearer anything' }), { secret: '', purge })).status).toBe(404)
    const get = new Request('https://site.example/api/revalidate', { headers: { authorization: `Bearer ${SECRET}` } })
    expect((await handleRevalidate(get, { secret: SECRET, purge })).status).toBe(405)
    expect(purge).not.toHaveBeenCalled()
  })
})

describe('Strapi read cache', () => {
  const STRAPI = 'http://strapi:1337'

  it('keys visitor GETs of content only', () => {
    const plain = new Headers({ accept: 'application/json' })
    expect(readCacheKey(`${STRAPI}/api/articles?locale=fr`, 'GET', plain)).toBe(`${STRAPI}/api/articles?locale=fr|application/json|`)
    expect(readCacheKey(`${STRAPI}/api/articles`, 'POST', plain)).toBeNull()
    expect(readCacheKey(`${STRAPI}/api/articles`, 'GET', new Headers({ authorization: 'Bearer t' }))).toBeNull()
    expect(readCacheKey(`${STRAPI}/api/articles`, 'GET', new Headers({ cookie: 'a=b' }))).toBeNull()
    expect(readCacheKey(`${STRAPI}/api/articles`, 'GET', new Headers({ range: 'bytes=0-1' }))).toBeNull()
    for (const path of ['/api/auth/me', '/api/users/me', '/api/connect/google', '/api/users-permissions/roles', '/_health']) {
      expect(readCacheKey(`${STRAPI}${path}`, 'GET', plain)).toBeNull()
    }
  })

  it('calls Strapi once per visitor read until purged', async () => {
    const reads = createStrapiReadCache({ ttlSeconds: 60, maxEntries: 10, maxBytes: 1024 * 1024 })
    const send = vi.fn(async () => Response.json({ data: [{ title: 'A' }] }))
    const read = async () => {
      const { response, status } = await reads.fetch(`${STRAPI}/api/articles`, 'GET', new Headers(), send)
      return { status, body: await response.json() }
    }
    expect(await read()).toEqual({ status: 'MISS', body: { data: [{ title: 'A' }] } })
    await vi.waitFor(() => expect(reads.stats.entries).toBe(1))
    expect(await read()).toEqual({ status: 'HIT', body: { data: [{ title: 'A' }] } })
    expect(send).toHaveBeenCalledTimes(1)
    reads.purge()
    expect((await read()).status).toBe('MISS')
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('does not store errors or personal answers', async () => {
    const reads = createStrapiReadCache({ ttlSeconds: 60, maxEntries: 10, maxBytes: 1024 * 1024 })
    const answers = [
      Response.json({ error: {} }, { status: 404 }),
      Response.json({ data: 1 }, { headers: { 'set-cookie': 'a=b' } }),
      Response.json({ data: 1 }, { headers: { 'cache-control': 'private, no-store' } }),
    ]
    for (const answer of answers) await reads.fetch(`${STRAPI}/api/global`, 'GET', new Headers(), async () => answer)
    expect(reads.stats.entries).toBe(0)
  })
})

describe('cache settings', () => {
  it('defaults to 60 s in production and off elsewhere', () => {
    expect(cacheSettings({ NODE_ENV: 'production' })).toEqual({ ttlSeconds: 60, maxEntries: 500, maxBytes: 64 * 1024 * 1024 })
    expect(cacheSettings({ NODE_ENV: 'development' }).ttlSeconds).toBe(0)
    expect(cacheSettings({ NODE_ENV: 'production', PAGE_CACHE_TTL: '0' }).ttlSeconds).toBe(0)
    expect(cacheSettings({ PAGE_CACHE_TTL: '30', PAGE_CACHE_MAX_ENTRIES: '10', PAGE_CACHE_MAX_MB: '1' })).toEqual({ ttlSeconds: 30, maxEntries: 10, maxBytes: 1024 * 1024 })
    expect(cacheSettings({ NODE_ENV: 'production', PAGE_CACHE_TTL: 'soon' }).ttlSeconds).toBe(60)
  })
})
