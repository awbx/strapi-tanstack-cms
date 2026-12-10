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

/*
 * A read whose token Strapi rejects (expired, revoked, signed with an old
 * secret): refreshed and retried, or answered as a visitor's with the
 * session cookies cleared when the session is over, like the BFF proxy does.
 * Without it a dead session cookie turned every server-rendered page into a 401.
 */
const retryRejected = createIsomorphicFn()
  .server(async (request: Request, response: Response) => {
    const method = request.method.toUpperCase()
    if (response.status !== 401 || !request.headers.has('authorization') || (method !== 'GET' && method !== 'HEAD')) {
      return response
    }
    const { fetchStrapiAsUser } = await import('./session/session.server')
    const url = new URL(request.url)
    const headers = new Headers(request.headers)
    headers.delete('authorization')
    await response.body?.cancel()
    return fetchStrapiAsUser(`${url.pathname}${url.search}`, { method, headers })
  })
  .client(async (_request: Request, response: Response) => response)

const sessionMiddleware: Middleware = {
  onRequest: ({ request }) => withSession(request),
  onResponse: ({ request, response }) => retryRejected(request, response),
}

/*
 * Server: a visitor's read (no Authorization once the session middleware
 * ran) may come from the in-process Strapi read cache (lib/cache), dropped
 * when Strapi publishes. Browser: plain fetch.
 */
const strapiFetch = createIsomorphicFn()
  .server((): typeof fetch => async (input, init) => {
    const request = new Request(input, init)
    const { caches } = await import('./cache/caches.server')
    const { response } = await caches().strapi.fetch(request.url, request.method, request.headers, () => fetch(request))
    return response
  })
  .client((): typeof fetch | undefined => undefined)

export const { $api, fetchClient } = createStrapiApi({
  baseUrl: baseUrl(),
  middleware: sessionMiddleware,
  fetch: strapiFetch(),
})
