import { keepPreviousData, matchQuery, MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { createRouter } from '@tanstack/react-router'
import { getGlobalStartContext } from '@tanstack/react-start'
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query'

import { NotFoundPage } from './components/status/error-page'
import { RouteError } from './components/status/route-error'
import { reportRequestError } from './lib/error-tracking'
import { getLocaleConfig, setLocaleConfig, type LocaleConfig } from './lib/i18n/locales'
import { publicErrorAdapter } from './lib/security/dehydrated-error'

// Import the generated route tree
import { routeTree } from './routeTree.gen'

export function createQueryClient() {
  const queryClient: QueryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // What the server rendered is not refetched as soon as it hydrates.
        staleTime: 60 * 1000,
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnMount: false,
        placeholderData: keepPreviousData,
      },
    },
    queryCache: new QueryCache({
      onError: (error, query) => {
        reportRequestError(error, 'query', query.queryKey)
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        reportRequestError(error, 'mutation', mutation.options.mutationKey)
      },
      // A mutation names the queries it makes stale: `meta: { invalidates: [queryKey, …] }`.
      onSuccess: async (_data, _variables, _context, mutation) => {
        const invalidates = mutation.meta?.invalidates
        if (!invalidates?.length) return
        await queryClient.invalidateQueries({
          predicate: (query) => invalidates.some((queryKey) => matchQuery({ queryKey }, query)),
          refetchType: 'all',
        })
      },
    }),
  })
  return queryClient
}

/*
 * The request's CSP nonce (src/server.ts passes it as the request context):
 * the router puts it on every script it renders and in a `csp-nonce` meta,
 * which the browser's router reads back. Undefined in the browser.
 */
function requestNonce(): string | undefined {
  try {
    const nonce = (getGlobalStartContext() as { nonce?: unknown } | undefined)?.nonce
    return typeof nonce === 'string' ? nonce : undefined
  } catch {
    // No request context (a server function, tests).
    return undefined
  }
}

// Create a new router instance
export const getRouter = () => {
  const queryClient = createQueryClient()

  const router = createRouter({
    routeTree,
    context: { queryClient },

    ssr: { nonce: requestNonce() },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    // Reports what a route's loader or render throws (GlitchTip).
    defaultErrorComponent: RouteError,
    defaultNotFoundComponent: () => <NotFoundPage />,
    /*
     * The site's languages, for the `{-$locale}` param's parse: the browser
     * matches the URL as soon as it hydrates, before any loader runs, so
     * the server's list comes with the page (lib/i18n/locales.ts).
     */
    dehydrate: (): { locales: LocaleConfig } => ({ locales: getLocaleConfig() }),
    hydrate: (dehydrated: { locales: LocaleConfig }) => setLocaleConfig(dehydrated?.locales),
  })

  // A loader's error reaches the browser without its message in production
  // (lib/security/dehydrated-error.ts). Not a constructor option: Start adds its own to these.
  router.options.serializationAdapters = [publicErrorAdapter({ production: import.meta.env.PROD, server: typeof window === 'undefined' })]

  setupRouterSsrQueryIntegration({ router, queryClient })

  return router
}
