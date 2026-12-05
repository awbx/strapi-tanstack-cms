/**
 * The app's typed Strapi client (`$api` for TanStack Query, `fetchClient` for
 * plain calls). See docs/specs/strapi-auth-and-typed-api.md.
 *
 * - Browser: through the BFF proxy (`/api/strapi/*`), which adds the session.
 * - Server (SSR loaders, server functions): straight to Strapi on the internal
 *   network, with the current request's session as a Bearer token.
 */
import { createStrapiApi, type Middleware } from '@cms/strapi-client'
import { createIsomorphicFn } from '@tanstack/react-start'

const baseUrl = createIsomorphicFn()
  .server(() => {
    const origin = process.env.STRAPI_INTERNAL_URL || process.env.VITE_STRAPI_URL || 'http://localhost:1337'
    return `${origin.replace(/\/+$/, '')}/api`
  })
  .client(() => '/api/strapi')

const withSession = createIsomorphicFn()
  .server(async (request: Request) => {
    const { getServerAuthHeaders } = await import('./session/session.server')
    for (const [name, value] of Object.entries(await getServerAuthHeaders())) {
      request.headers.set(name, value)
    }
    return request
  })
  .client(async (request: Request) => request)

const sessionMiddleware: Middleware = {
  onRequest: ({ request }) => withSession(request),
}

export const { $api, fetchClient } = createStrapiApi({
  baseUrl: baseUrl(),
  middleware: sessionMiddleware,
})
