import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute } from '@tanstack/react-router'

/*
 * Starts an OAuth sign-in (or link): remembers where to go afterwards in a
 * short-lived httpOnly cookie, then sends the browser to Strapi's grant flow
 * (`/api/connect/<provider>`), which redirects to the provider and comes back
 * to /auth/callback/<provider>.
 *
 * The browser has to reach Strapi's public URL for the grant flow, and the
 * grant session cookie Strapi sets there (`koa.sess`) must also be sent to
 * this site, where the callback server function hands it back to Strapi.
 * Locally that holds (cookies ignore ports: localhost:1337 and :3000 share
 * them); deployed, Strapi and the site need a common parent domain with the
 * session cookie set on it.
 */
async function start({ request, params }: { request: Request; params: { provider: string } }) {
  const provider = params.provider
  if (!AUTH_FEATURES.oauth.includes(provider as (typeof AUTH_FEATURES.oauth)[number])) {
    return new Response('Not Found', { status: 404 })
  }
  const { OAUTH_NEXT_COOKIE, OAUTH_NEXT_MAX_AGE, cookieOptions, isSecureRequest, serializeCookie } = await import(
    '@/lib/session/cookies'
  )
  const { nextUrlSchema } = await import('@/lib/session/next-url')

  const nextUrl = nextUrlSchema.parse(new URL(request.url).searchParams.get('nextUrl') ?? undefined)
  const strapi = (process.env.STRAPI_PUBLIC_URL || process.env.VITE_STRAPI_URL || 'http://localhost:1337').replace(/\/+$/, '')
  const headers = new Headers({ location: `${strapi}/api/connect/${encodeURIComponent(provider)}`, 'cache-control': 'no-store' })
  const secure = isSecureRequest(request.url)
  headers.append(
    'set-cookie',
    nextUrl
      ? serializeCookie(OAUTH_NEXT_COOKIE, nextUrl, cookieOptions(secure, OAUTH_NEXT_MAX_AGE))
      : serializeCookie(OAUTH_NEXT_COOKIE, '', cookieOptions(secure, 0)),
  )
  return new Response(null, { status: 302, headers })
}

export const Route = createFileRoute('/auth/social/$provider')({
  server: {
    handlers: {
      GET: start,
    },
  },
})
