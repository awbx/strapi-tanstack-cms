import { QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { articleQueries, RELATED_ARTICLES_LIMIT } from './-queries'

// The app's fetch client, minus the Start runtime: the browser's view.
const network = vi.hoisted(() => ({
  handler: (_request: Request): Response | Promise<Response> => new Response(null, { status: 404 }),
  requests: [] as Request[],
}))
vi.mock('@/lib/api', async () => {
  const { createStrapiApi } = await import('@cms/strapi-client')
  return createStrapiApi({
    baseUrl: 'http://site.test/api/strapi',
    fetch: (async (request: Request) => {
      network.requests.push(request.clone())
      return network.handler(request)
    }) as typeof fetch,
  })
})

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const strapiError = (status: number, name: string) => ({ data: null, error: { status, name, message: name, details: {} } })

const card = {
  id: 1,
  documentId: 'd1',
  title: 'Designing for calm',
  slug: 'designing-for-calm',
  excerpt: null,
  readingTime: 5,
  publishedAt: '2026-01-01T00:00:00.000Z',
  locale: 'en',
  coverImage: null,
  category: { id: 1, documentId: 'c1', name: 'Technology', slug: 'technology' },
  authors: [{ id: 1, documentId: 'p1', name: 'Lucas Ferreira', slug: 'lucas-ferreira', avatar: null }],
  tags: [{ id: 1, documentId: 't1', name: 'Design', slug: 'design' }],
}

afterEach(() => {
  network.requests.length = 0
})

describe('articleQueries.related', () => {
  it("asks Strapi for the article's related articles in the given locale, three of them", async () => {
    network.handler = () => json(200, { data: [card] })
    const result = await new QueryClient().fetchQuery(articleQueries.related('remote-first-planning', 'fr'))
    expect(result.data).toEqual([card])
    const url = new URL(network.requests[0].url)
    expect(url.pathname).toBe('/api/strapi/articles/remote-first-planning/related')
    expect(Object.fromEntries(url.searchParams)).toEqual({ locale: 'fr', limit: String(RELATED_ARTICLES_LIMIT) })
    expect(RELATED_ARTICLES_LIMIT).toBe(3)
  })

  it('has its own cache entry per article and locale', () => {
    const key = (slug: string, locale: string) => JSON.stringify(articleQueries.related(slug, locale).queryKey)
    expect(key('a', 'en')).not.toBe(key('a', 'fr'))
    expect(key('a', 'en')).not.toBe(key('b', 'en'))
    expect(key('a', 'en')).toBe(key('a', 'en'))
  })

  it('is empty when the article has no published version in the locale (404)', async () => {
    network.handler = () => json(404, strapiError(404, 'NotFoundError'))
    expect(await new QueryClient().fetchQuery(articleQueries.related('draft-only', 'en'))).toEqual({ data: [] })
  })

  it('fails on other errors', async () => {
    network.handler = () => json(500, strapiError(500, 'InternalServerError'))
    await expect(new QueryClient().fetchQuery(articleQueries.related('a', 'en'))).rejects.toMatchObject({ error: { status: 500 } })
  })
})
