/**
 * Site search: the input the server function accepts (zod), the result it
 * returns (serializable, highlights as text segments: never HTML), and the
 * `/search` page's URL state (nuqs).
 */
import { SEARCH_CONTENT_TYPES, type SearchContentType } from '@cms/shared/search'
import { parseAsInteger, parseAsString, parseAsStringLiteral } from 'nuqs'
import { z } from 'zod'

export const SEARCH_QUERY_MAX_LENGTH = 200
export const SEARCH_PAGE_SIZE_MAX = 20
export const SEARCH_PAGE_SIZE = 10
/** The ⌘K dialog's instant results. */
export const SEARCH_INSTANT_SIZE = 6
/** Meilisearch's `maxTotalHits` (Strapi's index settings): no page past it. */
export const SEARCH_MAX_PAGE = 50

export const searchInputSchema = z.object({
  q: z.string().trim().min(1).max(SEARCH_QUERY_MAX_LENGTH),
  locale: z.string().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/).max(35),
  type: z.enum(SEARCH_CONTENT_TYPES).nullable().default(null),
  page: z.number().int().min(1).max(SEARCH_MAX_PAGE).default(1),
  pageSize: z.number().int().min(1).max(SEARCH_PAGE_SIZE_MAX).default(SEARCH_PAGE_SIZE),
})

export type SearchInput = z.input<typeof searchInputSchema>
export type SearchParams = z.output<typeof searchInputSchema>

/** A run of text, matched by the query or not. */
export interface TextSegment {
  text: string
  match: boolean
}

export interface SearchHit {
  id: string
  type: SearchContentType
  url: string
  title: string
  /** The title with the query's words marked. */
  titleSegments: TextSegment[]
  /** Where the query matched: the body's cropped passage, else the excerpt. */
  snippet: TextSegment[]
  categoryName: string | null
  publishedAt: string | null
  image: { url: string; alt: string | null; focalPoint?: { x: number; y: number } } | null
}

export type SearchFacets = Record<SearchContentType, number>

export type SearchResult =
  | {
      ok: true
      query: string
      hits: SearchHit[]
      page: number
      pageSize: number
      /** Hits for the type asked (all types without one). */
      totalHits: number
      totalPages: number
      /** Hits per type for the query in this locale, whatever the type asked. */
      facets: SearchFacets
    }
  | { ok: false; error: 'unavailable'; message: string }

export const SEARCH_UNAVAILABLE_MESSAGE = 'Search is unavailable right now. Please try again in a moment.'

export const emptyFacets = (): SearchFacets => ({ page: 0, article: 0, event: 0 })

/** `/search?q=&type=&page=` */
export const searchPageParsers = {
  q: parseAsString.withDefault(''),
  type: parseAsStringLiteral(SEARCH_CONTENT_TYPES),
  page: parseAsInteger.withDefault(1),
}

/** The URL's values as the page queries them: trimmed, clipped, in range. */
export function normalizeSearchParams(search: { q?: string | null; type?: SearchContentType | null; page?: number | null }) {
  const page = Math.trunc(search.page ?? 1)
  return {
    q: (search.q ?? '').trim().slice(0, SEARCH_QUERY_MAX_LENGTH),
    type: search.type ?? null,
    page: Number.isFinite(page) ? Math.min(Math.max(page, 1), SEARCH_MAX_PAGE) : 1,
  }
}

export const TYPE_LABELS: Record<SearchContentType, { one: string; many: string }> = {
  page: { one: 'Page', many: 'Pages' },
  article: { one: 'Article', many: 'Articles' },
  event: { one: 'Event', many: 'Events' },
}
