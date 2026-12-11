/*
 * The OAuth round trip through the site, end to end and in-process: a browser
 * with a cookie jar, the site (OAuth relay, return page, socialCallback
 * server action), a stand-in for Strapi's users-permissions grant flow (koa
 * session cookie, state check, code exchange, single-use callback) and a mock
 * OAuth provider. The browser may only reach the site and the provider.
 *
 * Strapi's side of the same flow, with the real users-permissions and the
 * real redirect_uri, is in apps/strapi/tests/auth-extras.test.ts.
 */
import { createHmac, randomUUID } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import {
  ACCESS_COOKIE,
  cookieOptions,
  grantCookieHeader,
  grantSetCookies,
  OAUTH_GRANT_COOKIES,
  OAUTH_NEXT_COOKIE,
  parseCookies,
  REFRESH_COOKIE,
  serializeCookie,
  sessionSetCookies,
} from '@/lib/session/cookies'
import { nextUrlSchema } from '@/lib/session/next-url'

import { createAuthActions } from './actions.server'
import { createOAuthRelay } from './oauth-relay.server'

const SITE = 'https://site.example'
const STRAPI = 'http://strapi.internal:1337'
const IDP = 'https://idp.example'
const RELAY = `${SITE}/api/oauth/mock/callback`

interface Profile {
  id: string
  email: string
}

/** OAuth 2 provider: /authorize answers straight away for `next`; /token wants the same redirect_uri. */
function mockProvider() {
  const codes = new Map<string, { profile: Profile; redirectUri: string }>()
  const tokens = new Map<string, Profile>()
  const state = { next: { id: 'p1', email: 'ada@example.com' } as Profile, redirectUris: [] as string[] }
  async function handle(request: Request) {
    const url = new URL(request.url)
    if (url.pathname === '/authorize') {
      const redirectUri = url.searchParams.get('redirect_uri')!
      state.redirectUris.push(redirectUri)
      const code = randomUUID()
      codes.set(code, { profile: state.next, redirectUri })
      const back = new URL(redirectUri)
      back.searchParams.set('code', code)
      back.searchParams.set('state', url.searchParams.get('state') ?? '')
      return new Response(null, { status: 302, headers: { location: back.toString() } })
    }
    if (url.pathname === '/token') {
      const form = new URLSearchParams(await request.text())
      const entry = codes.get(form.get('code') ?? '')
      codes.delete(form.get('code') ?? '')
      if (!entry || entry.redirectUri !== form.get('redirect_uri')) return Response.json({ error: 'invalid_grant' }, { status: 400 })
      const token = randomUUID()
      tokens.set(token, entry.profile)
      return Response.json({ access_token: token })
    }
    if (url.pathname === '/userinfo') {
      const profile = tokens.get((request.headers.get('authorization') ?? '').replace(/^Bearer /, ''))
      return profile ? Response.json(profile) : new Response(null, { status: 401 })
    }
    return new Response(null, { status: 404 })
  }
  return { handle, state }
}

/**
 * Strapi's users-permissions grant flow as far as the site can tell: a signed
 * koa session cookie (`koa.sess`, `koa.sess.sig`), `/api/connect/:provider`
 * (state into the session, redirect to the provider with auth-extras'
 * redirect_uri), `/api/connect/:provider/callback` (state check, code
 * exchange, answer into the session, redirect to the client page) and
 * `/api/auth/:provider/callback` (single use, issues the session).
 */
function mockStrapi(net: typeof fetch) {
  const key = 'app-key'
  const sign = (value: string) => createHmac('sha256', key).update(`koa.sess=${value}`).digest('base64url')
  const calls: string[] = []
  type Session = { grant?: { state?: string; response?: { access_token: string } } }

  function read(request: Request): Session {
    const cookies = parseCookies(request.headers.get('cookie'))
    const value = cookies.get('koa.sess')
    if (!value || cookies.get('koa.sess.sig') !== sign(value)) return {}
    return JSON.parse(Buffer.from(value, 'base64').toString()) as Session
  }
  function write(headers: Headers, session: Session) {
    const value = Buffer.from(JSON.stringify(session)).toString('base64')
    headers.append('set-cookie', `koa.sess=${value}; path=/; expires=Thu, 01 Jan 2099 00:00:00 GMT; httponly`)
    headers.append('set-cookie', `koa.sess.sig=${sign(value)}; path=/; expires=Thu, 01 Jan 2099 00:00:00 GMT; httponly`)
  }
  const redirect = (location: string, session?: Session) => {
    const headers = new Headers({ location })
    if (session) write(headers, session)
    return new Response(null, { status: 302, headers })
  }

  async function handle(request: Request) {
    const url = new URL(request.url)
    calls.push(`${request.method} ${url.pathname}`)
    const session = read(request)
    if (url.pathname === '/api/connect/mock') {
      const state = randomUUID()
      const authorize = new URL(`${IDP}/authorize`)
      authorize.searchParams.set('client_id', 'mock')
      authorize.searchParams.set('redirect_uri', RELAY)
      authorize.searchParams.set('state', state)
      return redirect(authorize.toString(), { grant: { state } })
    }
    if (url.pathname === '/api/connect/mock/callback') {
      if (!session.grant?.state || session.grant.state !== url.searchParams.get('state')) {
        return redirect(`${SITE}/auth/callback/mock?error=oauth_error`, { grant: {} })
      }
      const token = await net(`${IDP}/token`, {
        method: 'POST',
        body: new URLSearchParams({ code: url.searchParams.get('code') ?? '', redirect_uri: RELAY }),
      })
      if (!token.ok) return redirect(`${SITE}/auth/callback/mock?error=oauth_error`, { grant: {} })
      const { access_token } = (await token.json()) as { access_token: string }
      return redirect(`${SITE}/auth/callback/mock`, { grant: { response: { access_token } } })
    }
    if (url.pathname === '/api/auth/mock/callback') {
      const answer = session.grant?.response
      if (!answer) {
        return Response.json({ data: null, error: { status: 400, name: 'ApplicationError', message: 'No provider session', details: {} } }, { status: 400 })
      }
      const profile = (await (await net(`${IDP}/userinfo`, { headers: { authorization: `Bearer ${answer.access_token}` } })).json()) as Profile
      const headers = new Headers()
      write(headers, { grant: {} })
      return Response.json({ jwt: 'access.jwt', refreshToken: `refresh-${profile.id}`, user: { id: 1, email: profile.email } }, { headers })
    }
    return new Response(null, { status: 404 })
  }
  return { handle, calls }
}

/** The site: the relay's two routes, the return page and the socialCallback server function. */
function site(net: typeof fetch) {
  const relay = createOAuthRelay({ strapiUrl: STRAPI, providers: ['mock'], fetch: net })
  return async (request: Request) => {
    const url = new URL(request.url)
    let match: RegExpMatchArray | null
    if ((match = url.pathname.match(/^\/auth\/social\/([^/]+)$/))) return relay.start(request, match[1]!)
    if ((match = url.pathname.match(/^\/api\/oauth\/([^/]+)\/callback$/))) return relay.callback(request, match[1]!)
    if (url.pathname.startsWith('/auth/callback/')) return new Response('<p>Signing in</p>', { headers: { 'content-type': 'text/html' } })
    if (url.pathname === '/_serverFn/social' && request.method === 'POST') {
      const cookies = parseCookies(request.headers.get('cookie'))
      const out: string[] = []
      const actions = createAuthActions({
        strapiUrl: STRAPI,
        fetch: net,
        fetchAsUser: () => Promise.reject(new Error('not signed in')),
        hasSession: () => cookies.has(ACCESS_COOKIE),
        establishSession: (tokens) => out.push(...sessionSetCookies(tokens, true)),
        clearSession: () => out.push(...sessionSetCookies(null, true)),
        forwardedHeaders: () => ({}),
        oauthSessionCookie: () => grantCookieHeader((name) => cookies.get(name)),
        clearOAuthSession: () => out.push(...grantSetCookies(null, true)),
        takeOAuthCallbackURL: () => {
          out.push(serializeCookie(OAUTH_NEXT_COOKIE, '', cookieOptions(true, 0)))
          return nextUrlSchema.parse(cookies.get(OAUTH_NEXT_COOKIE) || undefined)
        },
      })
      const result = await actions.socialCallback(await request.json())
      const headers = new Headers({ 'content-type': 'application/json' })
      for (const cookie of out) headers.append('set-cookie', cookie)
      return new Response(JSON.stringify(result), { headers })
    }
    return new Response(null, { status: 404 })
  }
}

interface StoredCookie {
  origin: string
  name: string
  value: string
  path: string
}

/** A browser: a cookie jar (host-only cookies, paths honoured) and redirects followed. */
function browser(route: (url: URL) => ((request: Request) => Promise<Response>) | undefined) {
  const jar: StoredCookie[] = []
  const visited: string[] = []

  const store = (origin: string, response: Response) => {
    for (const line of response.headers.getSetCookie()) {
      const [pair = '', ...attributes] = line.split(';').map((part) => part.trim())
      const index = pair.indexOf('=')
      const name = pair.slice(0, index)
      const value = pair.slice(index + 1)
      const path = attributes.find((a) => /^path=/i.test(a))?.slice(5) ?? '/'
      const expired = attributes.some((a) => /^max-age=0$/i.test(a))
      const at = jar.findIndex((c) => c.origin === origin && c.name === name && c.path === path)
      if (at !== -1) jar.splice(at, 1)
      if (!expired) jar.push({ origin, name, value, path })
    }
  }
  const cookieHeader = (url: URL) =>
    jar
      .filter((c) => c.origin === url.origin && (url.pathname === c.path || url.pathname.startsWith(c.path === '/' ? '/' : `${c.path}/`)))
      .map((c) => `${c.name}=${c.value}`)
      .join('; ')

  async function request(input: string, init: RequestInit = {}) {
    const url = new URL(input)
    visited.push(url.origin)
    const handler = route(url)
    if (!handler) throw new Error(`the browser cannot reach ${url.origin}`)
    const headers = new Headers(init.headers)
    const cookie = cookieHeader(url)
    if (cookie) headers.set('cookie', cookie)
    const response = await handler(new Request(url, { ...init, headers }))
    store(url.origin, response)
    return response
  }

  /** GET, following redirects like a browser does. */
  async function go(input: string) {
    let url = input
    for (let hops = 0; hops < 10; hops += 1) {
      const response = await request(url)
      const location = response.headers.get('location')
      if (response.status < 300 || response.status >= 400 || !location) return { response, url }
      url = new URL(location, url).toString()
    }
    throw new Error('too many redirects')
  }

  const post = (input: string, body: unknown) =>
    request(input, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

  return { request, go, post, jar, visited }
}

function setup() {
  const provider = mockProvider()
  // Server-to-server network: the site reaches Strapi and the provider, Strapi the provider.
  const net = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    const { origin } = new URL(request.url)
    if (origin === IDP) return provider.handle(request)
    if (origin === STRAPI) return strapi.handle(request)
    throw new Error(`no route to ${origin}`)
  }) as unknown as typeof fetch
  const strapi = mockStrapi(net)
  const handleSite = site(net)
  // The browser's network: the site and the provider only.
  const user = browser((url) => (url.origin === SITE ? handleSite : url.origin === IDP ? provider.handle : undefined))
  return { provider, strapi, user, net }
}

const names = (jar: StoredCookie[]) => jar.map((c) => `${c.name}@${c.path}`).sort()

describe('OAuth through the site (relay)', () => {
  it('signs in with the browser only ever on the site and the provider', async () => {
    const { provider, strapi, user } = setup()

    const back = await user.go(`${SITE}/auth/social/mock?nextUrl=%2Faccount`)
    expect(back.url).toBe(`${SITE}/auth/callback/mock`)
    expect(back.response.status).toBe(200)
    expect(provider.state.redirectUris).toEqual([RELAY])
    expect(strapi.calls).toEqual(['GET /api/connect/mock', 'GET /api/connect/mock/callback'])

    // Strapi's grant session sits in the site's cookies, on the relay's and the server functions' paths only.
    expect(new Set(user.jar.map((c) => c.origin))).toEqual(new Set([SITE]))
    expect(names(user.jar)).toEqual(
      [
        'cms_oauth_next@/',
        'cms_oauth_sess@/_serverFn',
        'cms_oauth_sess@/api/oauth',
        'cms_oauth_sess_sig@/_serverFn',
        'cms_oauth_sess_sig@/api/oauth',
      ].sort(),
    )

    // The return page's server function exchanges it for a session.
    const exchanged = await user.post(`${SITE}/_serverFn/social`, { provider: 'mock' })
    const result = (await exchanged.json()) as { data: { user: { email: string }; callbackURL?: string } | null }
    expect(result.data).toEqual({ user: { id: 1, email: 'ada@example.com' }, callbackURL: '/account' })
    expect(strapi.calls.at(-1)).toBe('GET /api/auth/mock/callback')

    // Signed in; the grant session is gone. Nothing ever went to Strapi's origin.
    expect(names(user.jar)).toEqual([`${ACCESS_COOKIE}@/`, `${REFRESH_COOKIE}@/`].sort())
    expect(new Set(user.visited)).toEqual(new Set([SITE, IDP]))
    expect(user.jar.some((c) => c.name.startsWith('koa.'))).toBe(false)

    // Single use.
    const again = await user.post(`${SITE}/_serverFn/social`, { provider: 'mock' })
    expect(((await again.json()) as { error: { error: { status: number } } }).error.error.status).toBe(400)
  })

  it("keeps Strapi's state check: a return with another state is refused", async () => {
    const { user, strapi } = setup()
    // A sign-in under way: Strapi's state is in the site's cookies, the browser is off to the provider.
    const start = await user.request(`${SITE}/auth/social/mock`)
    expect(new URL(start.headers.get('location')!).origin).toBe(IDP)

    // A provider return made for another sign-in (another state) lands in this browser.
    const forged = await user.go(`${RELAY}?code=whatever&state=forged`)
    expect(forged.url).toBe(`${SITE}/auth/callback/mock?error=oauth_error`)
    expect(strapi.calls).toEqual(['GET /api/connect/mock', 'GET /api/connect/mock/callback'])
    const exchanged = await user.post(`${SITE}/_serverFn/social`, { provider: 'mock' })
    expect(((await exchanged.json()) as { data: unknown }).data).toBeNull()
  })

  it('a provider return without a sign-in under way goes back with session_expired, Strapi untouched', async () => {
    const { user, strapi } = setup()
    const back = await user.go(`${RELAY}?code=c&state=s`)
    expect(back.url).toBe(`${SITE}/auth/callback/mock?error=session_expired`)
    expect(strapi.calls).toEqual([])
  })

  it('refuses unknown providers', async () => {
    const { user, strapi } = setup()
    expect((await user.go(`${SITE}/auth/social/other`)).response.status).toBe(404)
    expect((await user.go(`${SITE}/api/oauth/other/callback?code=c`)).response.status).toBe(404)
    expect(strapi.calls).toEqual([])
  })
})

describe('OAuth relay: what it passes on', () => {
  const grantCookies = ['koa.sess=s1; path=/; httponly', 'koa.sess.sig=g1; path=/; httponly']
  const strapiAnswer = (location: string, cookies = grantCookies) => {
    const headers = new Headers({ location })
    for (const cookie of cookies) headers.append('set-cookie', cookie)
    return new Response(null, { status: 302, headers })
  }
  const relayWith = (answer: () => Response | Promise<Response>) => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => answer())
    return {
      relay: createOAuthRelay({ strapiUrl: STRAPI, strapiPublicUrl: 'https://cms.example', providers: ['mock'], fetch: fetchMock as typeof fetch }),
      fetchMock,
    }
  }
  const siteCookies = (response: Response) => parseCookies(response.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '))

  it("rewrites a redirect to Strapi's own connect callback to the site's relay", async () => {
    for (const origin of [STRAPI, 'https://cms.example']) {
      const { relay } = relayWith(() => strapiAnswer(`${origin}/api/connect/mock/callback?code=c&state=s`))
      const response = await relay.start(new Request(`${SITE}/auth/social/mock`), 'mock')
      expect(response.headers.get('location')).toBe('/api/oauth/mock/callback?code=c&state=s')
    }
  })

  it('never sends the browser anywhere else on Strapi', async () => {
    const { relay } = relayWith(() => strapiAnswer(`https://cms.example/admin`))
    const response = await relay.start(new Request(`${SITE}/auth/social/mock`), 'mock')
    expect(response.headers.get('location')).toBe('/auth/callback/mock?error=oauth_unavailable')
  })

  it("tells Strapi the site is https, keeps its cookies httpOnly, Secure, Lax and short-lived, and drops Strapi's own", async () => {
    const { relay, fetchMock } = relayWith(() => strapiAnswer(`${IDP}/authorize?state=s`))
    const response = await relay.start(new Request(`${SITE}/auth/social/mock`), 'mock')
    expect(new Headers(fetchMock.mock.calls[0]![1]!.headers).get('x-forwarded-proto')).toBe('https')
    expect(response.headers.get('location')).toBe(`${IDP}/authorize?state=s`)
    const sess = response.headers.getSetCookie().filter((c) => c.startsWith(`${OAUTH_GRANT_COOKIES['koa.sess']}=`))
    expect(sess).toHaveLength(2)
    for (const cookie of sess) {
      expect(cookie).toMatch(/HttpOnly/)
      expect(cookie).toMatch(/Secure/)
      expect(cookie).toMatch(/SameSite=Lax/)
      expect(cookie).toMatch(/Max-Age=600/)
    }
    expect(siteCookies(response).get('cms_oauth_sess')).toBe('s1')
    expect(response.headers.getSetCookie().some((c) => c.startsWith('koa.'))).toBe(false)
  })

  it("hands the stored grant session to Strapi's connect callback and keeps it when Strapi does not rewrite it", async () => {
    const { relay, fetchMock } = relayWith(() => strapiAnswer(`${SITE}/auth/callback/mock`, []))
    const request = new Request(`${RELAY}?code=c&state=s`, { headers: { cookie: 'cms_oauth_sess=s1; cms_oauth_sess_sig=g1' } })
    const response = await relay.callback(request, 'mock')
    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toBe(`${STRAPI}/api/connect/mock/callback?code=c&state=s`)
    expect(new Headers(init!.headers).get('cookie')).toBe('koa.sess=s1; koa.sess.sig=g1')
    expect(init!.redirect).toBe('manual')
    expect(response.headers.get('location')).toBe(`${SITE}/auth/callback/mock`)
    expect(siteCookies(response).get('cms_oauth_sess_sig')).toBe('g1')
  })

  it("forwards the visitor's IP (the gateway's X-Forwarded-For entry, alone) so Strapi limits per visitor", async () => {
    const { relay, fetchMock } = relayWith(() => strapiAnswer(`${IDP}/authorize?state=s`))
    await relay.start(new Request(`${SITE}/auth/social/mock`, { headers: { 'x-forwarded-for': '198.51.100.7, 203.0.113.9' } }), 'mock')
    await relay.callback(
      new Request(`${RELAY}?code=c&state=s`, { headers: { 'x-forwarded-for': '203.0.113.9', cookie: 'cms_oauth_sess=s1; cms_oauth_sess_sig=g1' } }),
      'mock',
    )
    expect(fetchMock.mock.calls.map(([, init]) => new Headers(init!.headers).get('x-forwarded-for'))).toEqual(['203.0.113.9', '203.0.113.9'])
  })

  it('sends the browser back with an error when Strapi is down or answers without a redirect', async () => {
    for (const answer of [() => Promise.reject(new Error('down')), () => Response.json({ error: 'disabled' }, { status: 400 })]) {
      const { relay } = relayWith(answer)
      const response = await relay.start(new Request(`${SITE}/auth/social/mock`), 'mock')
      expect(response.headers.get('location')).toBe('/auth/callback/mock?error=oauth_unavailable')
      expect(siteCookies(response).get('cms_oauth_sess')).toBe('')
    }
  })
})
