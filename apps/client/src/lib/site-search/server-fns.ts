import { SEARCH_FEATURES } from '@cms/shared'
import { createServerFn } from '@tanstack/react-start'

import { searchInputSchema, SEARCH_UNAVAILABLE_MESSAGE, type SearchResult } from './schema'

/*
 * Site search, run on this server (the BFF): the browser never sees
 * Meilisearch's address or key. The input is validated with zod (query
 * length, locale, type, page, page size up to 20); every outcome, Meilisearch
 * down included, is a `SearchResult`.
 */
export const searchFn = createServerFn({ method: 'GET' })
  .validator(searchInputSchema)
  .handler(async ({ data }): Promise<SearchResult> => {
    if (!SEARCH_FEATURES.enabled) return { ok: false, error: 'unavailable', message: SEARCH_UNAVAILABLE_MESSAGE }
    const { meilisearchConfigFromEnv, searchMeilisearch } = await import('./meilisearch.server')
    return searchMeilisearch(data, meilisearchConfigFromEnv())
  })
