/*
 * The OpenID Connect side of the OAuth relay (microsoft, google, oidc):
 * what the site sends Strapi, which cookies it keeps, and where it sends the
 * browser. Strapi is a stand-in here; the real protocol checks (state,
 * nonce, PKCE, ID token) are tested against Strapi in
 * apps/strapi/tests/oidc.test.ts.
 */
import { describe, expect, it } from 'vitest'

import { ACCESS_COOKIE, OAUTH_NEXT_COOKIE, OAUTH_TRANSACTION_COOKIE, REFRESH_COOKIE } from '@/lib/session/cookies'
import { createStrapiSession } from '@/lib/session/strapi-session.server'

import { OAUTH_ERRORS, oauthErrorFor } from './oauth-errors'
import { createOAuthRelay, isSameSiteForm } from './oauth-relay.server'

const SITE = 'https://site.example'
const STRAPI = 'http://strapi.internal:1337'
const IDP = 'https://login.example/authorize?client_id=c'

/** A JWT-shaped token that does not expire soon (the session does not refresh it). */
const jwt = (sub: string) =>
  `h.${Buffer.from(JSON.stringify({ id: sub, exp: Math.floor(Date.now() / 1000) + 900 })).toString('base64url')}.s`

interface Call {
  path: string
  body: unknown
  authorization: string | null
  forwardedFor: string | null
}

function fakeStrapi(answer: (call: Call) => Response) {
  const calls: Call[] = []
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const headers = new Headers(init?.headers)
    const call = {
      path: url.pathname,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      authorization: headers.get('authorization'),
      forwardedFor: headers.get('x-forwarded-for'),
    }
    calls.push(call)
    return answer(call)
  }) as typeof globalThis.fetch
  const relay = createOAuthRelay({
    strapiUrl: STRAPI,
    providers: ['microsoft', 'google', 'github'],
    oidcProviders: ['microsoft', 'google'],
    session: createStrapiSession({ upstream: STRAPI, fetch }),
    fetch,
  })
  return { relay, calls }
}

const authorizeOk = () => Response.json({ url: IDP, transaction: 'sealed-transaction-value' })

/** Set-Cookie headers by name (the last one for a name and path wins in a browser). */
function setCookies(response: Response) {
  return response.headers.getSetCookie().map((header) => {
    const [pair = '', ...attributes] = header.split(';').map((part) => part.trim())
    const index = pair.indexOf('=')
    return {
      name: pair.slice(0, index),
      value: decodeURIComponent(pair.slice(index + 1)),
      path: attributes.find((a) => a.startsWith('Path='))?.slice(5),
      maxAge: Number(attributes.find((a) => a.startsWith('Max-Age='))?.slice(8) ?? Number.NaN),
      httpOnly: attributes.includes('HttpOnly'),
    }
  })
}
const cookieNamed = (response: Response, name: string, path = '/') =>
  setCookies(response).filter((c) => c.name === name && c.path === path).at(-1)

const browser = (path: string, init: RequestInit & { cookies?: Record<string, string> } = {}) => {
  const headers = new Headers(init.headers)
  if (init.cookies) headers.set('cookie', Object.entries(init.cookies).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; '))
  return new Request(`${SITE}${path}`, { ...init, headers })
}

describe('OpenID Connect start', () => {
  it('GET signs in: Strapi authorizes, the sealed transaction goes into an httpOnly cookie for the callback only', async () => {
    const { relay, calls } = fakeStrapi(authorizeOk)
    const response = await relay.start(
      browser('/auth/social/google?nextUrl=/articles', { headers: { 'x-forwarded-for': '198.51.100.7, 203.0.113.9' }, cookies: { [ACCESS_COOKIE]: jwt('1') } }),
      'google',
    )
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe(IDP)
    expect(calls).toEqual([
      { path: '/api/auth/oidc/google/authorize', body: { intent: 'signIn' }, authorization: null, forwardedFor: '203.0.113.9' },
    ])
    const tx = cookieNamed(response, OAUTH_TRANSACTION_COOKIE, '/api/oauth')
    expect(tx).toMatchObject({ value: 'sealed-transaction-value', httpOnly: true, maxAge: 600 })
    expect(cookieNamed(response, OAUTH_NEXT_COOKIE)?.value).toBe('/articles')
  })

  it('never keeps an off-site nextUrl (open redirect)', async () => {
    for (const next of ['https://evil.example', '//evil.example', '/\\evil.example']) {
      const { relay } = fakeStrapi(authorizeOk)
      const response = await relay.start(browser(`/auth/social/google?${new URLSearchParams({ nextUrl: next })}`), 'google')
      expect(cookieNamed(response, OAUTH_NEXT_COOKIE)).toMatchObject({ value: '', maxAge: 0 })
    }
  })

  it('linking is a same-site form POST, sent to Strapi as the signed-in user', async () => {
    const { relay, calls } = fakeStrapi(authorizeOk)
    const form = new URLSearchParams({ intent: 'link', nextUrl: '/account' })
    const response = await relay.startForm(
      browser('/auth/social/microsoft', {
        method: 'POST',
        body: form,
        headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/x-www-form-urlencoded' },
        cookies: { [ACCESS_COOKIE]: jwt('7') },
      }),
      'microsoft',
    )
    expect(response.status).toBe(303)
    expect(calls[0]).toMatchObject({ path: '/api/auth/oidc/microsoft/authorize', body: { intent: 'link' }, authorization: `Bearer ${jwt('7')}` })
  })

  it('refuses a cross-site link form (CSRF), and forms for grant providers', async () => {
    const { relay, calls } = fakeStrapi(authorizeOk)
    const post = (headers: Record<string, string>) =>
      browser('/auth/social/microsoft', { method: 'POST', body: 'intent=link', headers, cookies: { [ACCESS_COOKIE]: jwt('7') } })
    expect((await relay.startForm(post({ 'sec-fetch-site': 'cross-site' }), 'microsoft')).status).toBe(403)
    expect((await relay.startForm(post({ 'sec-fetch-site': 'same-site' }), 'microsoft')).status).toBe(403)
    expect((await relay.startForm(post({ origin: 'https://evil.example', host: 'site.example' }), 'microsoft')).status).toBe(403)
    expect((await relay.startForm(post({}), 'microsoft')).status).toBe(403)
    expect((await relay.startForm(post({ 'sec-fetch-site': 'same-origin' }), 'github')).status).toBe(404)
    expect(calls).toHaveLength(0)
  })

  it("a link without a session lands on the return page's signed_out error", async () => {
    const { relay } = fakeStrapi(() => Response.json({ error: { status: 401, details: {} } }, { status: 401 }))
    const response = await relay.startForm(
      browser('/auth/social/google', { method: 'POST', body: 'intent=link', headers: { 'sec-fetch-site': 'same-origin' } }),
      'google',
    )
    expect(response.headers.get('location')).toBe('/auth/callback/google?error=signed_out')
  })
})

describe('OpenID Connect callback', () => {
  const back = (search: string, cookies: Record<string, string> = { [OAUTH_TRANSACTION_COOKIE]: 'sealed', [OAUTH_NEXT_COOKIE]: '/articles' }) =>
    browser(`/api/oauth/google/callback?${search}`, { cookies })

  it('hands code, state and the transaction to Strapi, sets the session, clears the transaction', async () => {
    const { relay, calls } = fakeStrapi(() =>
      Response.json({ intent: 'signIn', created: true, jwt: jwt('3'), refreshToken: 'refresh-3', user: { id: 3 } }),
    )
    const response = await relay.callback(back('code=abc&state=st'), 'google')
    expect(calls[0]).toMatchObject({ path: '/api/auth/oidc/google/callback', body: { code: 'abc', state: 'st', transaction: 'sealed' } })
    expect(response.headers.get('location')).toBe('/auth/callback/google?status=signed-in&nextUrl=%2Farticles')
    expect(cookieNamed(response, ACCESS_COOKIE)?.value).toBe(jwt('3'))
    expect(cookieNamed(response, REFRESH_COOKIE)?.value).toBe('refresh-3')
    expect(cookieNamed(response, OAUTH_TRANSACTION_COOKIE, '/api/oauth')).toMatchObject({ value: '', maxAge: 0 })
    expect(cookieNamed(response, OAUTH_NEXT_COOKIE)).toMatchObject({ value: '', maxAge: 0 })
    // Strapi's answer never reaches the browser.
    expect(await response.text()).toBe('')
  })

  it('a link keeps the session and sends the signed-in user along', async () => {
    const { relay, calls } = fakeStrapi(() => Response.json({ intent: 'link', created: false, user: { id: 7 } }))
    const response = await relay.callback(
      back('code=abc&state=st', { [OAUTH_TRANSACTION_COOKIE]: 'sealed', [OAUTH_NEXT_COOKIE]: '/account', [ACCESS_COOKIE]: jwt('7') }),
      'google',
    )
    expect(calls[0]?.authorization).toBe(`Bearer ${jwt('7')}`)
    expect(response.headers.get('location')).toBe('/auth/callback/google?status=linked&nextUrl=%2Faccount')
    expect(cookieNamed(response, ACCESS_COOKIE)).toBeUndefined()
  })

  it('cancelled at the provider, no transaction, or no code: Strapi is not called', async () => {
    const { relay, calls } = fakeStrapi(() => new Response(null, { status: 500 }))
    expect((await relay.callback(back('error=access_denied&state=st'), 'google')).headers.get('location')).toBe(
      '/auth/callback/google?error=cancelled',
    )
    expect((await relay.callback(back('error=server_error'), 'google')).headers.get('location')).toBe('/auth/callback/google?error=failed')
    expect((await relay.callback(back('code=abc&state=st', {}), 'google')).headers.get('location')).toBe(
      '/auth/callback/google?error=session_expired',
    )
    expect((await relay.callback(back('state=st'), 'google')).headers.get('location')).toBe('/auth/callback/google?error=failed')
    expect(calls).toHaveLength(0)
  })

  it("Strapi's refusals become the return page's errors", async () => {
    const cases: Array<[number, Record<string, string>, string]> = [
      [400, { code: 'EMAIL_NOT_VERIFIED' }, 'email_not_verified'],
      [403, { code: 'BLOCKED' }, 'account_disabled'],
      [400, { code: 'ACCOUNT_EXISTS' }, 'account_exists'],
      [400, { code: 'OAUTH_FAILED', reason: 'state_used' }, 'session_expired'],
      [400, { code: 'OAUTH_FAILED', reason: 'nonce_mismatch' }, 'failed'],
      [429, {}, 'rate_limited'],
    ]
    for (const [status, details, expected] of cases) {
      const { relay } = fakeStrapi(() => Response.json({ error: { status, details } }, { status }))
      const response = await relay.callback(back('code=abc&state=st'), 'google')
      expect(response.headers.get('location')).toBe(`/auth/callback/google?error=${expected}`)
      expect(cookieNamed(response, ACCESS_COOKIE)).toBeUndefined()
    }
  })

  it('an off-site next cookie is dropped', async () => {
    const { relay } = fakeStrapi(() => Response.json({ intent: 'signIn', created: false, jwt: jwt('3'), refreshToken: 'r', user: { id: 3 } }))
    const response = await relay.callback(back('code=abc&state=st', { [OAUTH_TRANSACTION_COOKIE]: 'sealed', [OAUTH_NEXT_COOKIE]: '//evil.example' }), 'google')
    expect(response.headers.get('location')).toBe('/auth/callback/google?status=signed-in')
  })
})

describe('helpers', () => {
  it('isSameSiteForm', () => {
    const req = (headers: Record<string, string>) => new Request(`${SITE}/x`, { method: 'POST', headers })
    expect(isSameSiteForm(req({ 'sec-fetch-site': 'same-origin' }))).toBe(true)
    expect(isSameSiteForm(req({ origin: SITE, host: 'site.example' }))).toBe(true)
    expect(isSameSiteForm(req({ origin: 'null' }))).toBe(false)
  })

  it('every error has a key the page translates', () => {
    expect(OAUTH_ERRORS).toContain(oauthErrorFor(500, null))
    expect(oauthErrorFor(500, null)).toBe('oauth_unavailable')
  })
})
