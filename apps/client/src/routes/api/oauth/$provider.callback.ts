import { createFileRoute } from '@tanstack/react-router'

/*
 * The provider's `redirect_uri` (auth-extras sets it to this route): the
 * OAuth relay passes the provider's answer on to Strapi's
 * `/api/connect/<provider>/callback` with Strapi's grant session, then sends
 * the browser to /auth/callback/<provider>. See lib/auth/oauth-relay.server.ts.
 */
async function callback({ request, params }: { request: Request; params: { provider: string } }) {
  const { oauthRelay } = await import('@/lib/auth/request-actions.server')
  return oauthRelay().callback(request, params.provider)
}

export const Route = createFileRoute('/api/oauth/$provider/callback')({
  server: {
    handlers: {
      GET: callback,
    },
  },
})
