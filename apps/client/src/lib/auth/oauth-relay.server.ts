import '@tanstack/react-start/server-only'

import {
  cookieOptions,
  grantCookieHeader,
  grantSetCookies,
  isSecureRequest,
  OAUTH_GRANT_COOKIES,
  OAUTH_NEXT_COOKIE,
  OAUTH_NEXT_MAX_AGE,
  parseCookies,
  serializeCookie,
  type StrapiGrantCookie,
} from '@/lib/session/cookies'
import { nextUrlSchema } from '@/lib/session/next-url'

/*
 * The OAuth round trip through the site, so the browser never talks to
 * Strapi, whatever the domains:
 *
 *   browser → /auth/social/<provider>          start(): GET Strapi /api/connect/<provider>
 *           → provider (authorize)               (redirect_uri = this site's relay, set by auth-extras)
 *           → /api/oauth/<provider>/callback   callback(): GET Strapi /api/connect/<provider>/callback
 *           → /auth/callback/<provider>          (Strapi's grant `callback`, the client page)
 *           → socialCallback server function   GET Strapi /api/auth/<provider>/callback
 *
 * users-permissions keeps the OAuth state, then the provider's answer, in its
 * koa session cookie. The relay keeps that cookie for the browser in httpOnly
 * cookies of the site's own (short-lived, sent only to the relay and to server
 * functions) and hands it back to Strapi on the next hop. State checking stays
 * Strapi's: a return without the session that started it, or with another
 * state, is refused there.
 *
 * Framework-free: Request in, Response out (the server routes wire it up).
 */

export interface OAuthRelayOptions {
  /** Strapi's origin on the internal network (STRAPI_INTERNAL_URL), without /api. */
  strapiUrl: string
  /** Strapi's public origin, if it has one: redirects to it are rewritten or refused too. */
  strapiPublicUrl?: string
  /** Providers enabled on the site (`AUTH_FEATURES.oauth`). */
  providers: readonly string[]
  fetch?: typeof fetch
}

const PROVIDER = /^[a-z0-9][a-z0-9_-]{0,63}$/

/** The client page the flow ends on (and where errors are shown). */
const returnPage = (provider: string, error?: string) =>
  `/auth/callback/${encodeURIComponent(provider)}${error ? `?${new URLSearchParams({ error })}` : ''}`

export const relayCallbackPath = (provider: string) => `/api/oauth/${encodeURIComponent(provider)}/callback`

/** Strapi's koa session cookies from its answer, by Strapi's names. */
function grantFrom(response: Response) {
  const grant: Partial<Record<StrapiGrantCookie, string>> = {}
  for (const header of response.headers.getSetCookie()) {
    const [pair = ''] = header.split(';')
    const index = pair.indexOf('=')
    if (index === -1) continue
    const name = pair.slice(0, index).trim()
    if (name in OAUTH_GRANT_COOKIES) grant[name as StrapiGrantCookie] = pair.slice(index + 1).trim()
  }
  return grant
}

function redirect(location: string, cookies: string[]) {
  const headers = new Headers({ location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
  for (const cookie of cookies) headers.append('set-cookie', cookie)
  return new Response(null, { status: 302, headers })
}

export function createOAuthRelay({ strapiUrl, strapiPublicUrl, providers, fetch: fetcher = globalThis.fetch }: OAuthRelayOptions) {
  const base = strapiUrl.replace(/\/+$/, '')
  const strapiOrigins = new Set([new URL(base).origin, ...(strapiPublicUrl ? [new URL(strapiPublicUrl).origin] : [])])

  const known = (provider: string) => PROVIDER.test(provider) && providers.includes(provider)

  /**
   * Where to send the browser for Strapi's `Location`: the provider (or the
   * client page) as is; Strapi's own `/api/connect/<provider>/callback`
   * becomes this site's relay; anything else on Strapi is refused.
   */
  function relayLocation(location: string | null, provider: string): string | undefined {
    if (!location) return undefined
    let url: URL
    try {
      url = new URL(location, base)
    } catch {
      return undefined
    }
    if (!strapiOrigins.has(url.origin)) return url.toString()
    if (url.pathname === `/api/connect/${encodeURIComponent(provider)}/callback`) return `${relayCallbackPath(provider)}${url.search}`
    return undefined
  }

  /** Calls Strapi's connect route with the grant session, as the browser would have. */
  async function connect(request: Request, path: string, cookie: string | undefined) {
    const headers = new Headers({ accept: 'application/json' })
    if (cookie) headers.set('cookie', cookie)
    // Strapi marks its session cookie Secure in production: tell it (IS_PROXIED) the site is https.
    if (isSecureRequest(request.url)) headers.set('x-forwarded-proto', 'https')
    const userAgent = request.headers.get('user-agent')
    if (userAgent) headers.set('user-agent', userAgent)
    return fetcher(`${base}${path}`, { method: 'GET', headers, redirect: 'manual' })
  }

  /** Strapi's 302, relayed: its grant session into the site's cookies, its Location rewritten. */
  async function relay(response: Response, provider: string, secure: boolean, previous?: Partial<Record<StrapiGrantCookie, string>>) {
    const location = response.status >= 300 && response.status < 400 ? relayLocation(response.headers.get('location'), provider) : undefined
    await response.body?.cancel()
    const grant = { ...previous, ...grantFrom(response) }
    if (!location || !grant['koa.sess']) return redirect(returnPage(provider, 'oauth_unavailable'), grantSetCookies(null, secure))
    return redirect(location, grantSetCookies(grant, secure))
  }

  return {
    /** GET /auth/social/<provider>?nextUrl=: starts the grant flow, remembers where to go afterwards. */
    async start(request: Request, provider: string): Promise<Response> {
      if (!known(provider)) return new Response('Not Found', { status: 404 })
      const secure = isSecureRequest(request.url)
      const nextUrl = nextUrlSchema.parse(new URL(request.url).searchParams.get('nextUrl') ?? undefined)
      const next = nextUrl
        ? serializeCookie(OAUTH_NEXT_COOKIE, nextUrl, cookieOptions(secure, OAUTH_NEXT_MAX_AGE))
        : serializeCookie(OAUTH_NEXT_COOKIE, '', cookieOptions(secure, 0))

      let response: Response
      try {
        // A fresh grant session: a sign-in under way in another tab is replaced.
        response = await connect(request, `/api/connect/${encodeURIComponent(provider)}`, undefined)
      } catch {
        return redirect(returnPage(provider, 'oauth_unavailable'), [...grantSetCookies(null, secure), next])
      }
      const relayed = await relay(response, provider, secure)
      relayed.headers.append('set-cookie', next)
      return relayed
    },

    /** GET /api/oauth/<provider>/callback?code=&state=: the provider's return (redirect_uri), passed on to Strapi. */
    async callback(request: Request, provider: string): Promise<Response> {
      if (!known(provider)) return new Response('Not Found', { status: 404 })
      const secure = isSecureRequest(request.url)
      const cookies = parseCookies(request.headers.get('cookie'))
      const previous: Partial<Record<StrapiGrantCookie, string>> = {}
      for (const [strapiName, siteName] of Object.entries(OAUTH_GRANT_COOKIES)) {
        const value = cookies.get(siteName)
        if (value) previous[strapiName as StrapiGrantCookie] = value
      }
      const cookie = grantCookieHeader((name) => cookies.get(name))
      if (!cookie) return redirect(returnPage(provider, 'session_expired'), grantSetCookies(null, secure))

      let response: Response
      try {
        response = await connect(request, `/api/connect/${encodeURIComponent(provider)}/callback${new URL(request.url).search}`, cookie)
      } catch {
        return redirect(returnPage(provider, 'oauth_unavailable'), grantSetCookies(null, secure))
      }
      return relay(response, provider, secure, previous)
    },
  }
}

export type OAuthRelay = ReturnType<typeof createOAuthRelay>
