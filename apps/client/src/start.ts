import { isNotFound, isRedirect } from '@tanstack/react-router'
import { createMiddleware, createStart } from '@tanstack/react-start'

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

export const startInstance = createStart(() => ({
  functionMiddleware: [reportServerFunctionErrors],
}))
