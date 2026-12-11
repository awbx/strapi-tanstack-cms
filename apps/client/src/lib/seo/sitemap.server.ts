import '@tanstack/react-start/server-only'

import { FORMS_FEATURES } from '@cms/shared'
import { createStrapiApi } from '@cms/strapi-client'

import { loadLocaleConfig } from '@/lib/i18n/locales.server'
import { strapiInternalUrl } from '@/lib/session/session.server'

import type { SitemapContent, SitemapForm, SitemapVersion } from './sitemap'

/*
 * What the sitemap lists, read from Strapi and cached in memory for a few
 * minutes, so crawlers do not reach Strapi on every fetch. Published
 * versions only (REST's default status), as a visitor (no session), with
 * `fields` only, plus the metadata's `noindex` flag (entries marked noindex are
 * left out; tags and authors have no metadata, and only those with a
 * published article in the language are listed): per content type and
 * language, pages of
 * 100 `{ documentId, slug, locale, updatedAt }`. A document's language
 * versions share its documentId, which is how they are grouped into
 * alternates (no `localizations` join needed). When Strapi cannot answer,
 * the last content is kept; with none yet, the error goes to the route (503).
 */
const TTL_MS = 5 * 60 * 1000
const RETRY_MS = 30 * 1000
const TIMEOUT_MS = 10 * 1000
const PAGE_SIZE = 100 // Strapi's rest.maxLimit (apps/strapi/config/api.ts).
/** A runaway guard: 500 pages of 100 per type and language. */
const MAX_PAGES = 500

const fields = ['slug', 'locale', 'updatedAt'] as const

interface Cache {
  content: SitemapContent
  expires: number
}

let cache: Cache | undefined
let inflight: Promise<SitemapContent> | undefined

type Page = { data: SitemapVersion[]; pageCount: number }

function strapiApi(fetchImpl: typeof fetch) {
  return createStrapiApi({
    baseUrl: `${strapiInternalUrl().replace(/\/+$/, '')}/api`,
    fetch: (request: Request) => fetchImpl(new Request(request, { signal: AbortSignal.timeout(TIMEOUT_MS) })),
  }).fetchClient
}

async function readAll(type: string, readPage: (page: number) => Promise<Page>): Promise<SitemapVersion[]> {
  const versions: SitemapVersion[] = []
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data, pageCount } = await readPage(page)
    versions.push(...data)
    if (page >= pageCount || !data.length) return versions
  }
  console.warn(`[sitemap] ${type}: stopped after ${MAX_PAGES} pages of ${PAGE_SIZE}`)
  return versions
}

/** A version with its SEO metadata's `noindex` flag (populated for this alone). */
type IndexedVersion = SitemapVersion & { metadata?: { noindex?: boolean | null } | null }

function pageOf(type: string, result: { data?: { data: IndexedVersion[]; meta?: { pagination?: { pageCount?: number } } }; error?: unknown; response: Response }): Page {
  if (!result.data) throw new Error(`GET /api/${type} answered ${result.response.status}`)
  // An entry its editor marked noindex stays out of the sitemap.
  const data = result.data.data.filter((v) => v.metadata?.noindex !== true).map(({ metadata: _, ...version }) => version)
  return { data, pageCount: result.data.meta?.pagination?.pageCount ?? 1 }
}

async function fetchContent(fetchImpl: typeof fetch): Promise<SitemapContent> {
  const config = await loadLocaleConfig()
  const client = strapiApi(fetchImpl)
  const query = (locale: string, page: number) => ({
    fields: [...fields],
    // Only the noindex flag of the SEO metadata, to leave those entries out.
    populate: { metadata: { fields: ['noindex'] as const } },
    locale,
    pagination: { page, pageSize: PAGE_SIZE },
  })
  const perLocale = (read: (locale: string) => Promise<SitemapVersion[]>) =>
    Promise.all(config.locales.map((l) => read(l.code))).then((lists) => lists.flat())

  // Tags and authors: no SEO metadata; only those with a published article (an empty list page is not worth indexing).
  const listing = (locale: string, page: number) => ({
    fields: [...fields],
    filters: { articles: { publishedAt: { $notNull: true } } },
    locale,
    pagination: { page, pageSize: PAGE_SIZE },
  })

  const [pages, articles, events, tags, authors] = await Promise.all([
    perLocale((locale) => readAll('pages', async (page) => pageOf('pages', await client.GET('/pages', { params: { query: query(locale, page) } })))),
    perLocale((locale) => readAll('articles', async (page) => pageOf('articles', await client.GET('/articles', { params: { query: query(locale, page) } })))),
    perLocale((locale) => readAll('events', async (page) => pageOf('events', await client.GET('/events', { params: { query: query(locale, page) } })))),
    perLocale((locale) => readAll('tags', async (page) => pageOf('tags', await client.GET('/tags', { params: { query: listing(locale, page) } })))),
    perLocale((locale) => readAll('authors', async (page) => pageOf('authors', await client.GET('/authors', { params: { query: listing(locale, page) } })))),
  ])
  return { config, pages, articles, events, tags, authors, forms: await readForms(client) }
}

/** The public forms (unlisted and signed-in ones are never listed); none when the form builder is off or Strapi does not answer. */
async function readForms(client: ReturnType<typeof strapiApi>): Promise<SitemapForm[]> {
  if (!FORMS_FEATURES.enabled) return []
  try {
    const { data } = await client.GET('/forms')
    return (data?.data ?? []).map(({ slug, locales, updatedAt }) => ({ slug, locales, updatedAt }))
  } catch (error) {
    console.warn('[sitemap] Could not read the forms:', error instanceof Error ? error.message : error)
    return []
  }
}

/** The sitemap's content, cached for TTL_MS. */
export async function loadSitemapContent({ now = Date.now(), fetchImpl = fetch }: { now?: number; fetchImpl?: typeof fetch } = {}): Promise<SitemapContent> {
  if (cache && cache.expires > now) return cache.content
  inflight ??= (async () => {
    try {
      const content = await fetchContent(fetchImpl)
      cache = { content, expires: now + TTL_MS }
      return content
    } catch (error) {
      console.warn('[sitemap] Could not read the content from Strapi:', error instanceof Error ? error.message : error)
      if (!cache) throw error
      // The last sitemap, retried sooner.
      cache = { content: cache.content, expires: now + RETRY_MS }
      return cache.content
    } finally {
      inflight = undefined
    }
  })()
  return inflight
}

/** Tests only. */
export function resetSitemapCache() {
  cache = undefined
  inflight = undefined
}
