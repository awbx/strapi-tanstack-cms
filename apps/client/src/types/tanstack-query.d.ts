import type { QueryKey } from '@tanstack/react-query'

/*
 * Mutations name the queries they make stale; the router's MutationCache
 * invalidates them on success. Any QueryKey for now: once $api exists this
 * narrows to its query keys.
 */
declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: {
      invalidates?: ReadonlyArray<QueryKey>
    }
  }
}
