/**
 * Content missing in a language: a detail page (page, article, event) with no
 * version in the visitor's language shows the default locale's version (with
 * a notice, see FallbackNotice) instead of a 404; only a document that the
 * default locale does not have either is not found.
 *
 * One query does both lookups, so the loader and the component read the same
 * cache entry: the version in `locale`, else the default locale's. The
 * served version says which it is (Strapi returns each document's `locale`).
 */
import type { QueryFunctionContext, QueryKey } from '@tanstack/react-query'

interface DetailOptions {
  queryKey: readonly unknown[]
  queryFn: (...args: never[]) => unknown
}

type QueryFn = (context: QueryFunctionContext<QueryKey>) => Promise<unknown>

/** Strapi list bodies (`/pages?filters[slug]=…`): found when `data` has an entry. */
const hasDocument = (body: unknown) => {
  const data = (body as { data?: unknown } | null)?.data
  return Array.isArray(data) ? data.length > 0 : data != null
}

/** A 404 from Strapi (a single type without that locale). */
export const isStrapiNotFound = (error: unknown) => (error as { error?: { status?: number } } | null)?.error?.status === 404

/**
 * `make(locale)`'s query, falling back to `make(defaultLocale)` when Strapi
 * has no document in `locale`. Same data type; its own cache key.
 */
export function withLocaleFallback<O extends DetailOptions>(make: (locale: string) => O, locale: string, defaultLocale: string): O {
  const primary = make(locale)
  if (locale === defaultLocale) return primary
  const fallback = make(defaultLocale)
  // openapi-react-query's queryFn reads its request from the key it is called with.
  const run = (options: O, context: QueryFunctionContext<QueryKey>) =>
    (options.queryFn as unknown as QueryFn)({ ...context, queryKey: options.queryKey as QueryKey })
  const queryFn: QueryFn = async (context) => {
    try {
      const body = await run(primary, context)
      if (hasDocument(body)) return body
    } catch (error) {
      if (!isStrapiNotFound(error)) throw error
    }
    return run(fallback, context)
  }
  return {
    ...primary,
    queryKey: [...primary.queryKey, { fallback: defaultLocale }] as unknown as O['queryKey'],
    queryFn: queryFn as unknown as O['queryFn'],
  }
}

/** Whether the served document is another language's version than the page's (a fallback). */
export function isFallback(document: { locale?: string | null } | null | undefined, locale: string) {
  return !!document?.locale && document.locale !== locale
}
