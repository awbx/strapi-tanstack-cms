import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tanstack/react-start/server-only', () => ({}))
vi.mock('@/lib/session/session.server', () => ({ strapiInternalUrl: () => 'http://strapi.internal:1337/' }))
vi.mock('@/lib/i18n/locales.server', () => ({
  loadLocaleConfig: async () => ({ defaultLocale: 'en', locales: [{ code: 'en', name: 'English' }, { code: 'fr', name: 'French' }] }),
}))

const { loadSitemapContent, resetSitemapCache } = await import('./sitemap.server')

/** A Strapi that has two pages of articles in English, one of everything else. */
function strapi() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const type = url.pathname.split('/').pop()!
    // The form builder's public list: one call, every locale in each form.
    if (type === 'forms') return Response.json({ data: [{ documentId: 'f1', slug: 'quote-request', locales: ['en', 'fr'], updatedAt: '2026-12-01T00:00:00.000Z' }] })
    const locale = url.searchParams.get('locale')!
    const page = Number(url.searchParams.get('pagination[page]'))
    const pageCount = type === 'articles' && locale === 'en' ? 2 : 1
    const data = [
      { id: page, documentId: `${type}-${page}`, slug: `${type}-${locale}-${page}`, locale, updatedAt: '2026-12-01T00:00:00.000Z', metadata: { noindex: false } },
      // Marked noindex by its editor: left out.
      { id: 100 + page, documentId: `${type}-hidden-${page}`, slug: `${type}-${locale}-hidden`, locale, updatedAt: '2026-12-01T00:00:00.000Z', metadata: { noindex: true } },
    ]
    return Response.json({ data, meta: { pagination: { page, pageSize: 100, pageCount, total: pageCount } } })
  })
}

afterEach(() => {
  resetSitemapCache()
  vi.restoreAllMocks()
})

describe('loadSitemapContent', () => {
  it('reads published fields and the noindex flag only, per type and language, every page, without a session', async () => {
    const fetchImpl = strapi()
    const content = await loadSitemapContent({ fetchImpl, now: 0 })
    expect(content.articles.map((a) => a.slug)).toEqual(['articles-en-1', 'articles-en-2', 'articles-fr-1'])
    expect(content.pages).toHaveLength(2)
    expect(content.events).toHaveLength(2)
    expect(content.tags).toHaveLength(2)
    expect(content.authors).toHaveLength(2)
    expect(content.forms).toEqual([{ slug: 'quote-request', locales: ['en', 'fr'], updatedAt: '2026-12-01T00:00:00.000Z' }])
    // 5 types × 2 languages, plus the second page of English articles, plus the forms.
    expect(fetchImpl).toHaveBeenCalledTimes(12)
    const request = fetchImpl.mock.calls[0]![0] as Request
    const url = new URL(request.url)
    expect(url.origin + url.pathname).toMatch(/^http:\/\/strapi\.internal:1337\/api\/(pages|articles|events|tags|authors)$/)
    expect([...url.searchParams.keys()].filter((key) => key.startsWith('populate'))).toEqual(['populate[metadata][fields][0]'])
    expect(url.searchParams.get('populate[metadata][fields][0]')).toBe('noindex')
    expect(content.articles.every((a) => !('metadata' in a))).toBe(true)
    expect(url.searchParams.getAll('fields[0]').concat(url.searchParams.getAll('fields[1]'), url.searchParams.getAll('fields[2]'))).toEqual(['slug', 'locale', 'updatedAt'])
    expect(url.searchParams.get('pagination[pageSize]')).toBe('100')
    expect(url.searchParams.has('status')).toBe(false)
    expect(request.headers.has('authorization')).toBe(false)
  })

  it('reads tags and authors that have a published article, without metadata', async () => {
    const fetchImpl = strapi()
    await loadSitemapContent({ fetchImpl, now: 0 })
    const urls = fetchImpl.mock.calls.map(([input]) => new URL((input as Request).url))
    for (const type of ['tags', 'authors']) {
      const url = urls.find((u) => u.pathname.endsWith(`/${type}`))!
      expect(url.searchParams.get('filters[articles][publishedAt][$notNull]')).toBe('true')
      expect([...url.searchParams.keys()].some((key) => key.startsWith('populate'))).toBe(false)
    }
  })

  it('is cached for minutes, and one request is shared', async () => {
    const fetchImpl = strapi()
    await Promise.all([loadSitemapContent({ fetchImpl, now: 0 }), loadSitemapContent({ fetchImpl, now: 0 })])
    await loadSitemapContent({ fetchImpl, now: 4 * 60 * 1000 })
    expect(fetchImpl).toHaveBeenCalledTimes(12)
    await loadSitemapContent({ fetchImpl, now: 6 * 60 * 1000 })
    expect(fetchImpl).toHaveBeenCalledTimes(24)
  })

  it('keeps the last content when Strapi fails, and fails with none', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const down = vi.fn(async () => new Response('{}', { status: 502 }))
    await expect(loadSitemapContent({ fetchImpl: down, now: 0 })).rejects.toThrow(/answered 502/)

    const first = await loadSitemapContent({ fetchImpl: strapi(), now: 0 })
    const stale = await loadSitemapContent({ fetchImpl: down, now: 10 * 60 * 1000 })
    expect(stale).toBe(first)
  })

  it('lists no forms when Strapi cannot list them (the rest of the sitemap stands)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const base = strapi()
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) =>
      new URL((input as Request).url).pathname.endsWith('/forms') ? new Response('{}', { status: 500 }) : base(input),
    )
    const content = await loadSitemapContent({ fetchImpl, now: 0 })
    expect(content.forms).toEqual([])
    expect(content.pages).toHaveLength(2)
  })
})
