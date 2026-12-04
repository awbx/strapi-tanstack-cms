import type { paths } from '@cms/strapi-client'

/**
 * An `$api` query key, whole or as a prefix: `['get', '/articles']` matches
 * every articles query, `options.queryKey` from a factory matches just that one.
 */
export type ApiQueryKey = readonly ['get', keyof paths] | readonly ['get', keyof paths, unknown]

/*
 * Mutations name the queries they make stale; the router's MutationCache
 * invalidates them on success (partial match, like `invalidateQueries`).
 */
declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: {
      invalidates?: ReadonlyArray<ApiQueryKey>
    }
  }
}
