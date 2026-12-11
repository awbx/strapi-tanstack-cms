import '@tanstack/react-start/server-only'

import { createStrapiApi } from '@cms/strapi-client'

import { caches } from '@/lib/cache/caches.server'
import { strapiInternalUrl } from '@/lib/session/session.server'

import { FEED_SIZE, type FeedArticle } from './feed'

/*
 * What a language's feed lists, read from Strapi as a visitor (published
 * versions only, `fields` only) through the Strapi read cache (lib/cache):
 * kept for PAGE_CACHE_TTL and dropped when Strapi publishes
 * (POST /api/revalidate), like the pages. Errors go to the route (503).
 */
const TIMEOUT_MS = 10 * 1000
/** Read a few more than FEED_SIZE: entries marked noindex are filtered out after the read. */
const READ_SIZE = FEED_SIZE + 20

function strapiApi(fetchImpl: typeof fetch) {
  return createStrapiApi({
    baseUrl: `${strapiInternalUrl().replace(/\/+$/, '')}/api`,
    fetch: async (input: Request) => {
      const request = new Request(input, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      const { response } = await caches().strapi.fetch(request.url, request.method, request.headers, () => fetchImpl(request))
      return response
    },
  }).fetchClient
}

export interface FeedContent {
  /** Global's title suffix and description in the feed's language (the default locale's when it has none); null without a Global. */
  global: { metaTitleSuffix?: string | null; metaDescription?: string | null } | null
  articles: FeedArticle[]
}

export async function loadFeedContent(locale: string, defaultLocale: string, { fetchImpl = fetch }: { fetchImpl?: typeof fetch } = {}): Promise<FeedContent> {
  const client = strapiApi(fetchImpl)

  const readGlobal = async (l: string) => {
    const result = await client.GET('/global', {
      params: { query: { fields: ['metaTitleSuffix'], populate: { metadata: { fields: ['metaDescription'] } }, locale: l } },
    })
    if (result.response.status === 404) return null
    if (!result.data) throw new Error(`GET /api/global answered ${result.response.status}`)
    const data = result.data.data
    return { metaTitleSuffix: data.metaTitleSuffix, metaDescription: data.metadata?.metaDescription }
  }

  const readArticles = async () => {
    const result = await client.GET('/articles', {
      params: {
        query: {
          fields: ['title', 'slug', 'excerpt', 'publishedAt', 'updatedAt'],
          populate: {
            authors: { fields: ['name'] },
            category: { fields: ['name'] },
            coverImage: { fields: ['url', 'mime', 'size'] },
            metadata: { fields: ['noindex'] },
          },
          sort: ['publishedAt:desc'],
          locale,
          pagination: { page: 1, pageSize: READ_SIZE },
        },
      },
    })
    if (!result.data) throw new Error(`GET /api/articles answered ${result.response.status}`)
    return result.data.data as FeedArticle[]
  }

  const [global, articles] = await Promise.all([
    readGlobal(locale).then((found) => (found || locale === defaultLocale ? found : readGlobal(defaultLocale))),
    readArticles(),
  ])
  return { global, articles }
}
