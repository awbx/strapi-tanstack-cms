import { createFileRoute } from '@tanstack/react-router'

/*
 * Starts an OAuth sign-in (GET) or links a provider to the signed-in account
 * (same-site form POST, OpenID Connect providers). The browser never talks to
 * Strapi; where to go afterwards (`nextUrl`) waits in a short-lived httpOnly
 * cookie. See lib/auth/oauth-relay.server.ts:
 * - microsoft, google, oidc: auth-extras' OpenID Connect flow; Strapi's
 *   sealed transaction (state, nonce, PKCE verifier) waits in an httpOnly
 *   cookie until the provider returns to /api/oauth/<provider>/callback.
 * - other providers: users-permissions' grant flow, relayed.
 */
async function start({ request, params }: { request: Request; params: { provider: string } }) {
  const { oauthRelay } = await import('@/lib/auth/request-actions.server')
  return oauthRelay().start(request, params.provider)
}

async function startForm({ request, params }: { request: Request; params: { provider: string } }) {
  const { oauthRelay } = await import('@/lib/auth/request-actions.server')
  return oauthRelay().startForm(request, params.provider)
}

export const Route = createFileRoute('/auth/social/$provider')({
  server: {
    handlers: {
      GET: start,
      POST: startForm,
    },
  },
})
