/**
 * Site search queries (TanStack Query over the `searchFn` server function).
 * Keyed by the normalized input, so the page's loader (`ensureQueryData`)
 * and its component share one entry. An input that does not validate (an
 * empty query) is a query that never runs (`skipToken`).
 */
import { queryOptions, skipToken } from '@tanstack/react-query'

import { SEARCH_PAGE_SIZE, searchInputSchema, type SearchInput, type SearchResult } from './schema'
import { searchFn } from './server-fns'

export const searchQueries = {
  results: (input: SearchInput) => {
    const parsed = searchInputSchema.safeParse(input)
    const params = parsed.success ? parsed.data : null
    return queryOptions({
      queryKey: [
        'search',
        input.locale,
        (input.q ?? '').trim(),
        input.type ?? null,
        input.page ?? 1,
        input.pageSize ?? SEARCH_PAGE_SIZE,
      ] as const,
      queryFn: params ? (): Promise<SearchResult> => searchFn({ data: params }) : skipToken,
      // Results move only when editors publish: a short cache keeps back and
      // forward between pages instant.
      staleTime: 30_000,
    })
  },
}
