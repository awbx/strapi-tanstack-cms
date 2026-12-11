import { describe, expect, it, vi } from 'vitest'

import { meilisearchConfigFromEnv, multiSearchBody, searchMeilisearch, toHit, toSegments } from './meilisearch.server'
import { SEARCH_UNAVAILABLE_MESSAGE, searchInputSchema } from './schema'

const params = (input: Record<string, unknown> = {}) => searchInputSchema.parse({ q: 'solar', locale: 'en', ...input })
const config = (fetch: typeof globalThis.fetch) => ({ host: 'http://meili:7700', key: 'search-key', index: 'content', fetch })

const meiliHit = {
  id: 'article-abc-en',
  type: 'article',
  url: '/articles/solar',
  title: 'Solar panels',
  excerpt: 'All about panels',
  categoryName: 'Energy',
  publishedAt: '2026-11-02T10:00:00.000Z',
  image: { url: '/uploads/solar.jpg', alt: 'Panels' },
  _formatted: {
    title: 'Solar panels',
    excerpt: 'All about panels',
    body: '…the solar cells turn light…',
  },
}

const multiSearchReply = (hits: unknown[], facets: Record<string, number>, total = hits.length) =>
  Response.json({
    results: [
      { hits, totalHits: total, totalPages: Math.ceil(total / 10), page: 1, hitsPerPage: 10 },
      { hits: [], totalHits: total, facetDistribution: { type: facets } },
    ],
  })

describe('toSegments', () => {
  it('splits highlighted text into marked and plain runs', () => {
    expect(toSegments('a b c')).toEqual([
      { text: 'a ', match: false },
      { text: 'b', match: true },
      { text: ' c', match: false },
    ])
    expect(toSegments(undefined)).toEqual([])
  })

  it('keeps markup in the content as text', () => {
    expect(toSegments('<img src=x onerror=alert(1)> x')).toEqual([
      { text: '<img src=x onerror=alert(1)> ', match: false },
      { text: 'x', match: true },
    ])
  })
})

describe('multiSearchBody', () => {
  it('always filters by locale; by type only for the hits', () => {
    const [hits, facets] = multiSearchBody(params({ type: 'event', page: 3, pageSize: 5 }), 'content').queries
    expect(hits).toMatchObject({ indexUid: 'content', q: 'solar', filter: ['locale = "en"', 'type = "event"'], page: 3, hitsPerPage: 5 })
    expect(hits).toHaveProperty('attributesToCrop', ['body'])
    expect(facets).toMatchObject({ filter: ['locale = "en"'], facets: ['type'], hitsPerPage: 0 })
  })

  it('quotes filter values', () => {
    const body = multiSearchBody({ ...params(), locale: 'en"; DROP' }, 'content')
    expect(body.queries[0]!.filter[0]).toBe('locale = "en\\"; DROP"')
  })
})

describe('toHit', () => {
  it('maps a hit: title marks, the body passage where the query matched', () => {
    expect(toHit(meiliHit)).toEqual({
      id: 'article-abc-en',
      type: 'article',
      url: '/articles/solar',
      title: 'Solar panels',
      titleSegments: [
        { text: 'Solar', match: true },
        { text: ' panels', match: false },
      ],
      snippet: [
        { text: '…the ', match: false },
        { text: 'solar', match: true },
        { text: ' cells turn light…', match: false },
      ],
      categoryName: 'Energy',
      publishedAt: '2026-11-02T10:00:00.000Z',
      image: { url: '/uploads/solar.jpg', alt: 'Panels' },
    })
  })

  it('falls back to the excerpt when the body did not match', () => {
    const hit = toHit({ ...meiliHit, _formatted: { ...meiliHit._formatted, body: 'unrelated text', excerpt: 'Solar intro' } })
    expect(hit?.snippet).toEqual([
      { text: 'Solar', match: true },
      { text: ' intro', match: false },
    ])
  })

  it("keeps the image's focal point when it has one", () => {
    expect(toHit({ ...meiliHit, image: { url: '/uploads/solar.jpg', alt: null, focalPoint: { x: 30, y: 60 } } })?.image).toEqual({
      url: '/uploads/solar.jpg',
      alt: null,
      focalPoint: { x: 30, y: 60 },
    })
    expect(toHit({ ...meiliHit, image: { url: '/uploads/solar.jpg', alt: null, focalPoint: 'x' } })?.image).toEqual({
      url: '/uploads/solar.jpg',
      alt: null,
    })
  })

  it('drops hits that are not site paths or of an unknown type', () => {
    expect(toHit({ ...meiliHit, url: 'https://evil.example' })).toBeNull()
    expect(toHit({ ...meiliHit, url: '//evil.example' })).toBeNull()
    expect(toHit({ ...meiliHit, type: 'category' })).toBeNull()
    expect(toHit({ ...meiliHit, title: undefined })).toBeNull()
  })
})

describe('searchMeilisearch', () => {
  it('posts one multi-search with the search key and returns hits and counts per type', async () => {
    const fetch = vi.fn(async () => multiSearchReply([meiliHit], { article: 1, page: 2 }))
    const result = await searchMeilisearch(params(), config(fetch as unknown as typeof globalThis.fetch))
    expect(result).toMatchObject({ ok: true, query: 'solar', totalHits: 1, totalPages: 1, facets: { page: 2, article: 1, event: 0 } })
    expect(result.ok && result.hits.map((h) => h.id)).toEqual(['article-abc-en'])
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://meili:7700/multi-search')
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer search-key')
  })

  it('is "unavailable", not an exception, when Meilisearch is down or failing', async () => {
    const unavailable = { ok: false, error: 'unavailable', message: SEARCH_UNAVAILABLE_MESSAGE }
    const down = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    expect(await searchMeilisearch(params(), config(down as unknown as typeof globalThis.fetch))).toEqual(unavailable)
    const failing = vi.fn(async () => new Response('{"message":"invalid api key"}', { status: 403 }))
    expect(await searchMeilisearch(params(), config(failing as unknown as typeof globalThis.fetch))).toEqual(unavailable)
    expect(await searchMeilisearch(params(), null)).toEqual(unavailable)
  })

  it('treats a missing index (nothing indexed yet) as no results', async () => {
    const missing = vi.fn(async () => new Response('{"code":"index_not_found"}', { status: 404 }))
    expect(await searchMeilisearch(params(), config(missing as unknown as typeof globalThis.fetch))).toMatchObject({ ok: true, hits: [], totalHits: 0 })
  })
})

describe('meilisearchConfigFromEnv', () => {
  it('reads the server env; none without a host', () => {
    expect(meilisearchConfigFromEnv({})).toBeNull()
    expect(meilisearchConfigFromEnv({ MEILISEARCH_HOST: 'http://m:7700/', MEILISEARCH_SEARCH_KEY: 'k' })).toEqual({
      host: 'http://m:7700',
      key: 'k',
      index: 'content',
    })
    expect(meilisearchConfigFromEnv({ MEILISEARCH_HOST: 'http://m', MEILISEARCH_INDEX: 'site' })?.index).toBe('site')
  })
})
