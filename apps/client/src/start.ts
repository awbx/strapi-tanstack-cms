import { isNotFound, isRedirect } from '@tanstack/react-router'
import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'

/*
 * Every server function (Strapi fetches) that fails is reported by the server
 * SDK, its event id logged, and rethrown: the route's error boundary still
 * shows it. The import is inside .server(), which the build strips from the
 * browser bundle, so @sentry/node never reaches it.
 */
const reportServerFunctionErrors = createMiddleware({ type: 'function' }).server(async ({ next }) => {
  try {
    return await next()
  } catch (error) {
    if (!isRedirect(error) && !isNotFound(error)) {
      const { reportServerError } = await import('@/lib/error-tracking/server')
      reportServerError(error, { mechanism: 'server-function' }, 'server function failed')
    }
    throw error
  }
})

/*
 * Server functions (sign-in, sign-up, sign-out...) set the session cookies:
 * same-origin calls only. Browsers send Sec-Fetch-Site (same-origin passes);
 * older ones fall back to Origin, matched on host because behind the TLS
 * ingress this server sees http:// while the page is https://.
 */
const csrf = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === 'serverFn',
  origin: (origin, ctx) => {
    try {
      return new URL(origin).host === new URL(ctx.request.url).host
    } catch {
      return false
    }
  },
})

/*
 * The site's languages (Strapi's locales, cached on the server for minutes)
 * before the request is routed: the router matches `/fr/...` against them
 * (routes/{-$locale}/route.tsx), synchronously.
 */
const locales = createMiddleware().server(async ({ next }) => {
  const { loadLocaleConfig } = await import('@/lib/i18n/locales.server')
  await loadLocaleConfig()
  return next()
})

export const startInstance = createStart(() => ({
  requestMiddleware: [csrf, locales],
  functionMiddleware: [reportServerFunctionErrors],
}))
