import '@tanstack/react-start/server-only'

import {
  ACCESS_COOKIE,
  cookieOptions,
  grantCookieHeader,
  grantSetCookies,
  isSecureRequest,
  OAUTH_GRANT_COOKIES,
  OAUTH_NEXT_COOKIE,
  OAUTH_TRANSACTION_COOKIE,
  REFRESH_COOKIE,
  sessionSetCookies,
  transactionSetCookies,
  OAUTH_NEXT_MAX_AGE,
  parseCookies,
  serializeCookie,
  type StrapiGrantCookie,
} from '@/lib/session/cookies'
import { nextUrlSchema } from '@/lib/session/next-url'
import type { StrapiSession } from '@/lib/session/strapi-session.server'

import { visitorHeaders } from './forwarded.server'
import { oauthErrorFor, type OAuthErrorKey } from './oauth-errors'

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
  /** Of those, the ones on auth-extras' OpenID Connect flow (`OIDC_PROVIDERS`); see ./oidc-relay below. */
  oidcProviders?: readonly string[]
  /** Strapi as the browser's user (session cookies to Bearer, refreshed): linking a provider needs it. */
  session?: Pick<StrapiSession, 'send'>
  fetch?: typeof fetch
}

const PROVIDER = /^[a-z0-9][a-z0-9_-]{0,63}$/

/** The client page the flow ends on (and where errors are shown). */
const returnPage = (provider: string, error?: string, extra: Record<string, string> = {}) => {
  const search = new URLSearchParams({ ...(error ? { error } : {}), ...extra }).toString()
  return `/auth/callback/${encodeURIComponent(provider)}${search ? `?${search}` : ''}`
}

/*
 * A POST that starts a link must come from this site's own page: the
 * browser says so (Sec-Fetch-Site), or, from an older one, the Origin
 * header names this host. Neither: refused (CSRF).
 */
export function isSameSiteForm(request: Request) {
  const site = request.headers.get('sec-fetch-site')
  if (site) return site === 'same-origin'
  const origin = request.headers.get('origin')
  if (!origin || origin === 'null') return false
  try {
    return new URL(origin).host === (request.headers.get('host') ?? new URL(request.url).host)
  } catch {
    return false
  }
}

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

function redirect(location: string, cookies: string[], status = 302) {
  const headers = new Headers({ location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
  for (const cookie of cookies) headers.append('set-cookie', cookie)
  return new Response(null, { status, headers })
}

export function createOAuthRelay({
  strapiUrl,
  strapiPublicUrl,
  providers,
  oidcProviders,
  session,
  fetch: fetcher = globalThis.fetch,
}: OAuthRelayOptions) {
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
    for (const [name, value] of Object.entries(visitorHeaders((name) => request.headers.get(name), undefined))) headers.set(name, value)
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

  // ─── OpenID Connect (auth-extras' own flow) ─────────────────────────────────
  /*
   *   browser → /auth/social/<provider>        GET (sign in) or same-site form POST (link):
   *                                            Strapi POST /api/auth/oidc/<p>/authorize
   *                                            → { url, transaction }; the transaction
   *                                            (sealed by Strapi: state, nonce, PKCE
   *                                            verifier, who links) into an httpOnly cookie
   *           → provider (authorize, PKCE S256)
   *           → /api/oauth/<provider>/callback Strapi POST /api/auth/oidc/<p>/callback
   *                                            { code, state, transaction } (+ the user's
   *                                            Bearer): session cookies set here
   *           → /auth/callback/<provider>?status=signed-in|linked&nextUrl= (or ?error=)
   *
   * The callback is this site's route, so every cookie stays first-party
   * (SameSite=Lax rides the provider's top-level redirect back) and the
   * browser never talks to Strapi. The transaction cookie is single use.
   */
  const oidc = new Set(oidcProviders ?? [])
  const isOidc = (provider: string) => known(provider) && oidc.has(provider)

  const tokensOf = (request: Request) => {
    const cookies = parseCookies(request.headers.get('cookie'))
    return { jwt: cookies.get(ACCESS_COOKIE) || undefined, refreshToken: cookies.get(REFRESH_COOKIE) || undefined }
  }

  /** POSTs JSON to Strapi, as the browser's user when it has a session (and `asUser`). */
  async function strapiPost(request: Request, path: string, body: unknown, asUser: boolean) {
    const headers = new Headers({ 'content-type': 'application/json', accept: 'application/json' })
    for (const [name, value] of Object.entries(visitorHeaders((name) => request.headers.get(name), undefined))) headers.set(name, value)
    const init: RequestInit = { method: 'POST', headers, body: JSON.stringify(body), redirect: 'manual' }
    const tokens = tokensOf(request)
    if (asUser && session && (tokens.jwt || tokens.refreshToken)) {
      return session.send(`${base}${path}`, init, tokens, { replayable: true })
    }
    return { response: await fetcher(`${base}${path}`, init), change: undefined }
  }

  const readJson = async (response: Response): Promise<unknown> => {
    try {
      return await response.json()
    } catch {
      return null
    }
  }

  const transactionCookies = transactionSetCookies

  const sessionCookies = (change: Parameters<typeof sessionSetCookies>[0] | undefined, secure: boolean) =>
    change === undefined ? [] : sessionSetCookies(change, secure)

  async function oidcStart(request: Request, provider: string, intent: 'signIn' | 'link', nextUrl: string | undefined) {
    const secure = isSecureRequest(request.url)
    const next = nextUrl
      ? serializeCookie(OAUTH_NEXT_COOKIE, nextUrl, cookieOptions(secure, OAUTH_NEXT_MAX_AGE))
      : serializeCookie(OAUTH_NEXT_COOKIE, '', cookieOptions(secure, 0))
    const status = request.method === 'POST' ? 303 : 302
    const fail = (error: OAuthErrorKey, cookies: string[] = []) =>
      redirect(returnPage(provider, error), [...transactionCookies(null, secure), ...cookies], status)

    let result: Awaited<ReturnType<typeof strapiPost>>
    try {
      result = await strapiPost(request, `/api/auth/oidc/${encodeURIComponent(provider)}/authorize`, { intent }, intent === 'link')
    } catch {
      return fail('oauth_unavailable')
    }
    const { response, change } = result
    const body = (await readJson(response)) as { url?: unknown; transaction?: unknown } | null
    if (!response.ok) return fail(oauthErrorFor(response.status, body), sessionCookies(change, secure))
    const url = typeof body?.url === 'string' ? body.url : ''
    if (!/^https?:\/\//.test(url) || typeof body?.transaction !== 'string') return fail('oauth_unavailable')
    return redirect(url, [...transactionCookies(body.transaction, secure), next, ...sessionCookies(change, secure)], status)
  }

  async function oidcCallback(request: Request, provider: string) {
    const secure = isSecureRequest(request.url)
    const params = new URL(request.url).searchParams
    const cookies = parseCookies(request.headers.get('cookie'))
    const transaction = cookies.get(OAUTH_TRANSACTION_COOKIE)
    const nextUrl = nextUrlSchema.parse(cookies.get(OAUTH_NEXT_COOKIE) || undefined)
    // Single use, whatever happens next.
    const cleared = [...transactionCookies(null, secure), serializeCookie(OAUTH_NEXT_COOKIE, '', cookieOptions(secure, 0))]
    const fail = (error: OAuthErrorKey, more: string[] = []) => redirect(returnPage(provider, error), [...cleared, ...more])

    const providerError = params.get('error')
    if (providerError) return fail(providerError === 'access_denied' ? 'cancelled' : 'failed')
    if (!transaction) return fail('session_expired')
    const code = params.get('code')
    const state = params.get('state')
    if (!code || !state) return fail('failed')

    let result: Awaited<ReturnType<typeof strapiPost>>
    try {
      result = await strapiPost(request, `/api/auth/oidc/${encodeURIComponent(provider)}/callback`, { code, state, transaction }, true)
    } catch {
      return fail('oauth_unavailable')
    }
    const { response, change } = result
    const body = (await readJson(response)) as { intent?: unknown; jwt?: unknown; refreshToken?: unknown } | null
    if (!response.ok) return fail(oauthErrorFor(response.status, body), sessionCookies(change, secure))

    const extra: Record<string, string> = nextUrl ? { nextUrl } : {}
    if (body?.intent === 'link') {
      return redirect(returnPage(provider, undefined, { status: 'linked', ...extra }), [...cleared, ...sessionCookies(change, secure)])
    }
    if (typeof body?.jwt !== 'string' || typeof body.refreshToken !== 'string') return fail('failed')
    return redirect(returnPage(provider, undefined, { status: 'signed-in', ...extra }), [
      ...cleared,
      ...sessionSetCookies({ jwt: body.jwt, refreshToken: body.refreshToken }, secure),
    ])
  }

  return {
    /**
     * POST /auth/social/<provider> (form: intent=link, nextUrl=): links an
     * OpenID Connect provider to the signed-in account. Same-site forms only.
     */
    async startForm(request: Request, provider: string): Promise<Response> {
      if (!isOidc(provider)) return new Response('Not Found', { status: 404 })
      if (!isSameSiteForm(request)) return new Response('Cross-site request refused', { status: 403 })
      const form = new URLSearchParams(await request.text())
      const intent = form.get('intent') === 'link' ? 'link' : 'signIn'
      return oidcStart(request, provider, intent, nextUrlSchema.parse(form.get('nextUrl') ?? undefined))
    },

    /** GET /auth/social/<provider>?nextUrl=: starts the grant flow, remembers where to go afterwards. */
    async start(request: Request, provider: string): Promise<Response> {
      if (!known(provider)) return new Response('Not Found', { status: 404 })
      if (isOidc(provider)) {
        // A GET only signs in: linking changes the account, so it is a same-site form POST.
        return oidcStart(request, provider, 'signIn', nextUrlSchema.parse(new URL(request.url).searchParams.get('nextUrl') ?? undefined))
      }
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
      if (isOidc(provider)) return oidcCallback(request, provider)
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
