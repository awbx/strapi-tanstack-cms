import { afterEach, describe, expect, it, vi } from 'vitest'

import { createStrapiReadCache } from '@/lib/cache/strapi-read-cache'

const readCache = createStrapiReadCache({ ttlSeconds: 60, maxEntries: 100, maxBytes: 1024 * 1024 })

vi.mock('@tanstack/react-start/server-only', () => ({}))
vi.mock('@/lib/session/session.server', () => ({ strapiInternalUrl: () => 'http://strapi.internal:1337/' }))
// The process's read cache: what POST /api/revalidate purges.
vi.mock('@/lib/cache/caches.server', () => ({ caches: () => ({ strapi: readCache }), purgeCaches: () => readCache.purge() }))

const { loadFeedContent } = await import('./feed.server')
const { purgeCaches } = await import('@/lib/cache/caches.server')

const ARTICLE = { id: 1, documentId: 'a1', title: 'Hello', slug: 'hello', locale: 'fr', publishedAt: '2026-12-01T00:00:00.000Z' }

/** A Strapi with articles in every language and a Global only in English (unless `globals` says otherwise). */
function strapi({ globals = ['en'], articlesStatus = 200 }: { globals?: string[]; articlesStatus?: number } = {}) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const locale = url.searchParams.get('locale')!
    if (url.pathname.endsWith('/global')) {
      if (!globals.includes(locale)) return Response.json({ data: null, error: { status: 404 } }, { status: 404 })
      return Response.json({ data: { id: 1, documentId: 'g', metaTitleSuffix: ` | Acme ${locale}`, metadata: { metaDescription: `About ${locale}` } } })
    }
    if (articlesStatus !== 200) return Response.json({ error: { status: articlesStatus } }, { status: articlesStatus })
    return Response.json({ data: [{ ...ARTICLE, locale }], meta: { pagination: { page: 1, pageSize: 50, pageCount: 1, total: 1 } } })
  })
}

afterEach(() => {
  readCache.purge()
  vi.restoreAllMocks()
})

describe('loadFeedContent', () => {
  it('reads the language\'s published articles (fields only, newest first) as a visitor', async () => {
    const fetchImpl = strapi()
    const content = await loadFeedContent('en', 'en', { fetchImpl })
    expect(content.global).toEqual({ metaTitleSuffix: ' | Acme en', metaDescription: 'About en' })
    expect(content.articles.map((a) => a.slug)).toEqual(['hello'])

    const request = fetchImpl.mock.calls.map(([r]) => r as Request).find((r) => r.url.includes('/articles'))!
    const url = new URL(request.url)
    expect(url.origin + url.pathname).toBe('http://strapi.internal:1337/api/articles')
    expect(url.searchParams.get('locale')).toBe('en')
    expect(url.searchParams.get('sort[0]')).toBe('publishedAt:desc')
    expect(url.searchParams.get('populate[metadata][fields][0]')).toBe('noindex')
    expect(url.searchParams.get('pagination[pageSize]')).toBe('50')
    expect(url.searchParams.has('status')).toBe(false)
    expect(request.headers.has('authorization')).toBe(false)
  })

  it('takes the default locale\'s Global when the language has none, and none at all on a fresh database', async () => {
    expect((await loadFeedContent('fr', 'en', { fetchImpl: strapi() })).global?.metaTitleSuffix).toBe(' | Acme en')
    readCache.purge()
    expect((await loadFeedContent('fr', 'en', { fetchImpl: strapi({ globals: ['fr', 'en'] }) })).global?.metaTitleSuffix).toBe(' | Acme fr')
    readCache.purge()
    expect((await loadFeedContent('en', 'en', { fetchImpl: strapi({ globals: [] }) })).global).toBeNull()
  })

  it('throws when Strapi cannot list the articles (the route answers 503)', async () => {
    await expect(loadFeedContent('en', 'en', { fetchImpl: strapi({ articlesStatus: 500 }) })).rejects.toThrow('GET /api/articles answered 500')
  })

  it('is kept in the Strapi read cache until a publish purges it', async () => {
    const fetchImpl = strapi()
    await loadFeedContent('en', 'en', { fetchImpl })
    await loadFeedContent('en', 'en', { fetchImpl })
    expect(fetchImpl).toHaveBeenCalledTimes(2) // global + articles, once
    purgeCaches()
    await loadFeedContent('en', 'en', { fetchImpl })
    expect(fetchImpl).toHaveBeenCalledTimes(4)
  })
})
