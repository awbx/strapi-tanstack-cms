/**
 * The search server function's work: one multi-search request to
 * Meilisearch with the search-only key (`MEILISEARCH_SEARCH_KEY`, held by
 * this server only), always filtered to the page's locale:
 *
 * 1. the hits: the type asked (if any), a page of them, the title
 *    highlighted and the body cropped around the match;
 * 2. the counts per type (facet on `type`), without the type filter, for
 *    the tabs.
 *
 * Any failure (Meilisearch down, a timeout, a wrong key) is a result, not an
 * exception: the page shows "search unavailable" instead of an error page.
 */
import '@tanstack/react-start/server-only'

import { DEFAULT_SEARCH_INDEX, isSearchContentType } from '@cms/shared/search'

import { parseFocalPoint } from '@/lib/images/focal-point'

import {
  emptyFacets,
  SEARCH_UNAVAILABLE_MESSAGE,
  type SearchFacets,
  type SearchHit,
  type SearchParams,
  type SearchResult,
  type TextSegment,
} from './schema'

export interface MeilisearchConfig {
  host: string
  /** The search-only key. */
  key?: string
  index: string
  fetch?: typeof fetch
  timeoutMs?: number
}

/** From env: `MEILISEARCH_HOST`, `MEILISEARCH_SEARCH_KEY`, `MEILISEARCH_INDEX`. */
export function meilisearchConfigFromEnv(env: Record<string, string | undefined> = process.env): MeilisearchConfig | null {
  const host = env.MEILISEARCH_HOST?.trim().replace(/\/+$/, '')
  if (!host) return null
  return { host, key: env.MEILISEARCH_SEARCH_KEY?.trim() || undefined, index: env.MEILISEARCH_INDEX?.trim() || DEFAULT_SEARCH_INDEX }
}

// Private-use characters: they cannot occur in the content, so splitting on
// them is exact, and the snippets never carry markup.
const PRE = '\uE000'
const POST = '\uE001'

/** Meilisearch's highlighted text as segments. */
export function toSegments(value: unknown): TextSegment[] {
  if (typeof value !== 'string' || !value) return []
  const segments: TextSegment[] = []
  let match = false
  for (const part of value.split(/([\uE000\uE001])/)) {
    if (part === PRE) match = true
    else if (part === POST) match = false
    else if (part) segments.push({ text: part, match })
  }
  return segments
}

const quote = (value: string) => `"${value.replace(/["\\]/g, '\\$&')}"`

/** The Meilisearch multi-search body for `params` (exported for the tests). */
export function multiSearchBody(params: SearchParams, index: string) {
  const locale = `locale = ${quote(params.locale)}`
  const common = {
    indexUid: index,
    q: params.q,
    highlightPreTag: PRE,
    highlightPostTag: POST,
  }
  return {
    queries: [
      {
        ...common,
        filter: params.type ? [locale, `type = ${quote(params.type)}`] : [locale],
        page: params.page,
        hitsPerPage: params.pageSize,
        attributesToRetrieve: ['id', 'type', 'url', 'title', 'excerpt', 'categoryName', 'publishedAt', 'image'],
        attributesToHighlight: ['title', 'excerpt', 'body'],
        attributesToCrop: ['body'],
        cropLength: 28,
        cropMarker: '…',
      },
      { ...common, filter: [locale], facets: ['type'], hitsPerPage: 0, page: 1 },
    ],
  }
}

interface MeiliHit {
  id?: unknown
  type?: unknown
  url?: unknown
  title?: unknown
  excerpt?: unknown
  categoryName?: unknown
  publishedAt?: unknown
  image?: { url?: unknown; alt?: unknown; focalPoint?: unknown } | null
  _formatted?: { title?: unknown; excerpt?: unknown; body?: unknown }
}

interface MeiliResult {
  hits?: MeiliHit[]
  totalHits?: number
  totalPages?: number
  page?: number
  hitsPerPage?: number
  facetDistribution?: { type?: Record<string, number> }
}

const string = (value: unknown) => (typeof value === 'string' ? value : null)

function withFocalPoint<T extends object>(image: T, value: unknown): T & { focalPoint?: { x: number; y: number } } {
  const focalPoint = parseFocalPoint(value)
  return focalPoint ? { ...image, focalPoint } : image
}

/** A hit as the page renders it; null when Meilisearch returned something unusable. */
export function toHit(hit: MeiliHit): SearchHit | null {
  const id = string(hit.id)
  const url = string(hit.url)
  const title = string(hit.title)
  if (!id || !url || !url.startsWith('/') || url.startsWith('//') || !title || !isSearchContentType(hit.type)) return null
  const formatted = hit._formatted ?? {}
  const body = toSegments(formatted.body)
  const excerpt = toSegments(formatted.excerpt)
  // The body's passage when the query matched there; the excerpt otherwise.
  const snippet = body.some((s) => s.match) || !excerpt.length ? body : excerpt
  const imageUrl = string(hit.image?.url)
  return {
    id,
    type: hit.type,
    url,
    title,
    titleSegments: toSegments(formatted.title).length ? toSegments(formatted.title) : [{ text: title, match: false }],
    snippet: snippet.length ? snippet : excerpt,
    categoryName: string(hit.categoryName),
    publishedAt: string(hit.publishedAt),
    image: imageUrl ? withFocalPoint({ url: imageUrl, alt: string(hit.image?.alt) }, hit.image?.focalPoint) : null,
  }
}

function toFacets(distribution: Record<string, number> | undefined): SearchFacets {
  const facets = emptyFacets()
  for (const [type, count] of Object.entries(distribution ?? {})) {
    if (isSearchContentType(type) && Number.isFinite(count)) facets[type] = count
  }
  return facets
}

export async function searchMeilisearch(params: SearchParams, config: MeilisearchConfig | null): Promise<SearchResult> {
  const unavailable: SearchResult = { ok: false, error: 'unavailable', message: SEARCH_UNAVAILABLE_MESSAGE }
  if (!config) return unavailable
  let response: Response
  try {
    response = await (config.fetch ?? fetch)(`${config.host}/multi-search`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(config.key && { authorization: `Bearer ${config.key}` }),
      },
      body: JSON.stringify(multiSearchBody(params, config.index)),
      signal: AbortSignal.timeout(config.timeoutMs ?? 5000),
    })
  } catch (error) {
    console.warn(`[search] Meilisearch at ${config.host} is unreachable: ${(error as Error).message}`)
    return unavailable
  }
  if (!response.ok) {
    // 404: no index yet (nothing indexed); anything else is a fault to look at.
    if (response.status !== 404) console.warn(`[search] Meilisearch answered ${response.status}: ${(await response.text()).slice(0, 200)}`)
    return response.status === 404
      ? { ok: true, query: params.q, hits: [], page: params.page, pageSize: params.pageSize, totalHits: 0, totalPages: 0, facets: emptyFacets() }
      : unavailable
  }
  let body: { results?: MeiliResult[] }
  try {
    body = (await response.json()) as { results?: MeiliResult[] }
  } catch {
    return unavailable
  }
  const [hits, counts] = body.results ?? []
  return {
    ok: true,
    query: params.q,
    hits: (hits?.hits ?? []).map(toHit).filter((hit): hit is SearchHit => hit !== null),
    page: hits?.page ?? params.page,
    pageSize: params.pageSize,
    totalHits: hits?.totalHits ?? 0,
    totalPages: hits?.totalPages ?? 0,
    facets: toFacets(counts?.facetDistribution?.type),
  }
}
