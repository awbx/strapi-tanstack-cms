import { createFileRoute } from '@tanstack/react-router'

/*
 * Starts an OAuth sign-in (or link): the OAuth relay opens Strapi's grant
 * flow (`/api/connect/<provider>`) from the server, keeps Strapi's grant
 * session in the site's own cookies and sends the browser to the provider,
 * which returns to /api/oauth/<provider>/callback. Where to go afterwards
 * (`?nextUrl=`) waits in a short-lived httpOnly cookie. The browser never
 * talks to Strapi. See lib/auth/oauth-relay.server.ts.
 */
async function start({ request, params }: { request: Request; params: { provider: string } }) {
  const { oauthRelay } = await import('@/lib/auth/request-actions.server')
  return oauthRelay().start(request, params.provider)
}

export const Route = createFileRoute('/auth/social/$provider')({
  server: {
    handlers: {
      GET: start,
    },
  },
})
