import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { ACCESS_COOKIE, REFRESH_COOKIE } from './cookies'
import { createStrapiReadCache } from '../cache/strapi-read-cache'
import { createStrapiProxy } from './proxy.server'
import { createStrapiSession } from './strapi-session.server'

const STRAPI = 'http://strapi.internal:1337'
const SITE = 'https://site.example'

/** An unsigned JWT: the proxy only reads `exp`, Strapi verifies. */
function jwt(name: string, expiresInSeconds = 900) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ id: 1, name, exp: Math.floor(Date.now() / 1000) + expiresInSeconds })}.sig`
}

const OLD = jwt('old')
const NEW = jwt('new')

type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>

function setup(handler: Handler) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => handler(new URL(String(input)), init))
  const session = createStrapiSession({ upstream: STRAPI, fetch: fetchMock as typeof fetch })
  const proxy = createStrapiProxy({ session })
  const calls = (path: string) => fetchMock.mock.calls.filter(([input]) => new URL(String(input)).pathname === path)
  return { proxy, fetchMock, calls }
}

/*
 * A request from the site's own pages: browsers send `Sec-Fetch-Site:
 * same-origin` (`fetchSite: null` leaves it out, like an older browser).
 */
function browserRequest(
  path: string,
  { cookies = {}, site = SITE, fetchSite = 'same-origin', ...init }: RequestInit & { cookies?: Record<string, string>; site?: string; fetchSite?: string | null } = {},
) {
  const headers = new Headers(init.headers)
  if (fetchSite !== null && !headers.has('sec-fetch-site')) headers.set('sec-fetch-site', fetchSite)
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')
  if (cookie) headers.set('cookie', cookie)
  return new Request(`${site}/api/strapi/${path}`, { ...init, headers })
}

function setCookies(response: Response) {
  return response.headers.getSetCookie()
}

function cookieValue(response: Response, name: string) {
  const line = setCookies(response).find((cookie) => cookie.startsWith(`${name}=`))
  return line?.slice(name.length + 1).split(';')[0]
}

function bearer(init: RequestInit) {
  return new Headers(init.headers).get('authorization')
}

/** Strapi: accepts the NEW token only, rotates refresh token r1 → r2. */
function strapi({ refreshDelay = 0, refreshStatus = 200 } = {}): Handler {
  return async (url, init) => {
    if (url.pathname === '/api/auth/refresh') {
      await new Promise((resolve) => setTimeout(resolve, refreshDelay))
      const body = JSON.parse(String(init.body)) as { refreshToken: string }
      if (refreshStatus !== 200 || body.refreshToken !== 'r1') {
        return Response.json({ data: null, error: { status: 401, name: 'UnauthorizedError', message: 'Invalid refresh token' } }, { status: refreshStatus === 200 ? 401 : refreshStatus })
      }
      return Response.json({ jwt: NEW, refreshToken: 'r2' })
    }
    const authorization = bearer(init)
    if (authorization && authorization !== `Bearer ${NEW}`) {
      return Response.json({ data: null, error: { status: 401, name: 'UnauthorizedError', message: 'Invalid token' } }, { status: 401 })
    }
    return Response.json({ data: { path: url.pathname, auth: Boolean(authorization) } })
  }
}

describe('BFF proxy: cookie to Bearer', () => {
  it('sends the access cookie as Bearer and nothing else from the browser', async () => {
    const { proxy, fetchMock } = setup(strapi())
    const response = await proxy(
      browserRequest('articles?page=2', {
        cookies: { [ACCESS_COOKIE]: NEW, [REFRESH_COOKIE]: 'r1', analytics: 'abc' },
        headers: { authorization: 'Bearer forged', host: 'site.example', 'x-custom': '1', accept: 'application/json', connection: 'keep-alive' },
      }),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ data: { path: '/api/articles', auth: true } })

    const [input, init] = fetchMock.mock.calls[0]!
    expect(String(input)).toBe(`${STRAPI}/api/articles?page=2`)
    const sent = new Headers(init!.headers)
    expect(sent.get('authorization')).toBe(`Bearer ${NEW}`)
    expect(sent.get('cookie')).toBeNull()
    expect(sent.get('host')).toBeNull()
    expect(sent.get('x-custom')).toBeNull()
    expect(sent.get('connection')).toBeNull()
    expect(sent.get('accept')).toBe('application/json')
    // Unchanged session: no cookies written.
    expect(setCookies(response)).toEqual([])
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('goes anonymous without a session, ignoring a browser Authorization header', async () => {
    const { proxy, fetchMock } = setup(strapi())
    const response = await proxy(browserRequest('articles', { headers: { authorization: `Bearer ${NEW}` } }))
    expect(await response.json()).toEqual({ data: { path: '/api/articles', auth: false } })
    expect(bearer(fetchMock.mock.calls[0]![1]!)).toBeNull()
    expect(setCookies(response)).toEqual([])
  })

  it("drops Strapi's cookies and hop-by-hop headers from the response", async () => {
    const { proxy } = setup(() => {
      const headers = new Headers({ 'content-type': 'application/json', 'x-strapi-thing': 'kept', connection: 'close' })
      headers.append('set-cookie', 'strapi_up_refresh=secret; HttpOnly')
      headers.append('set-cookie', 'koa.sess=1')
      return new Response('{}', { headers })
    })
    const response = await proxy(browserRequest('articles'))
    expect(setCookies(response)).toEqual([])
    expect(response.headers.get('x-strapi-thing')).toBe('kept')
    expect(response.headers.get('connection')).toBeNull()
  })
})

describe('BFF proxy: refresh', () => {
  it('refreshes once on a 401 and retries, for concurrent requests too', async () => {
    const { proxy, calls } = setup(strapi({ refreshDelay: 20 }))
    const requests = Array.from({ length: 5 }, (_, index) =>
      proxy(browserRequest(`articles/${index}`, { cookies: { [ACCESS_COOKIE]: OLD, [REFRESH_COOKIE]: 'r1' } })),
    )
    const responses = await Promise.all(requests)

    expect(calls('/api/auth/refresh')).toHaveLength(1)
    for (const [index, response] of responses.entries()) {
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ data: { path: `/api/articles/${index}`, auth: true } })
      expect(cookieValue(response, ACCESS_COOKIE)).toBe(NEW)
      expect(cookieValue(response, REFRESH_COOKIE)).toBe('r2')
    }
    // Each request: a 401 with the old token, then the retry with the new one.
    expect(calls('/api/articles/0').map(([, init]) => bearer(init!))).toEqual([`Bearer ${OLD}`, `Bearer ${NEW}`])
  })

  it('sends the refresh token in the body, as users-permissions expects', async () => {
    const { proxy, calls } = setup(strapi())
    await proxy(browserRequest('articles', { cookies: { [ACCESS_COOKIE]: OLD, [REFRESH_COOKIE]: 'r1' } }))
    const [, init] = calls('/api/auth/refresh')[0]!
    expect(init!.method).toBe('POST')
    expect(JSON.parse(String(init!.body))).toEqual({ refreshToken: 'r1' })
    expect(new Headers(init!.headers).get('cookie')).toBeNull()
  })

  it('refreshes before the call when the access token has expired or is gone', async () => {
    const { proxy, calls } = setup(strapi())
    const expired = await proxy(browserRequest('articles', { cookies: { [ACCESS_COOKIE]: jwt('old', -10), [REFRESH_COOKIE]: 'r1' } }))
    expect(expired.status).toBe(200)
    expect(calls('/api/articles').map(([, init]) => bearer(init!))).toEqual([`Bearer ${NEW}`])

    const missing = await proxy(browserRequest('events', { cookies: { [REFRESH_COOKIE]: 'r1' } }))
    expect(missing.status).toBe(200)
    expect(cookieValue(missing, ACCESS_COOKIE)).toBe(NEW)
  })

  it('clears the cookies when the refresh is rejected, and answers a read as a visitor', async () => {
    const { proxy, calls } = setup(strapi({ refreshStatus: 401 }))
    const response = await proxy(browserRequest('articles', { cookies: { [ACCESS_COOKIE]: OLD, [REFRESH_COOKIE]: 'r1' } }))

    // A dead session never hides public content: the read is retried without a token.
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ data: { path: '/api/articles', auth: false } })
    expect(calls('/api/auth/refresh')).toHaveLength(1)
    expect(calls('/api/articles').map(([, init]) => bearer(init as RequestInit))).toEqual([`Bearer ${OLD}`, null])
    const cleared = setCookies(response)
    expect(cleared).toHaveLength(2)
    expect(cleared).toEqual(
      expect.arrayContaining([expect.stringMatching(new RegExp(`^${ACCESS_COOKIE}=;.*Max-Age=0`)), expect.stringMatching(new RegExp(`^${REFRESH_COOKIE}=;.*Max-Age=0`))]),
    )
  })

  it('clears the cookies when a rejected token has no refresh token, and answers a read as a visitor', async () => {
    const { proxy, calls } = setup(strapi())
    const response = await proxy(browserRequest('articles', { cookies: { [ACCESS_COOKIE]: OLD } }))
    expect(response.status).toBe(200)
    expect(calls('/api/auth/refresh')).toHaveLength(0)
    expect(calls('/api/articles')).toHaveLength(2)
    expect(cookieValue(response, ACCESS_COOKIE)).toBe('')
  })

  it('never replays a write without the user when the session is over', async () => {
    const { proxy, calls } = setup(strapi({ refreshStatus: 401 }))
    const response = await proxy(
      browserRequest('lead-form-submissions', {
        method: 'POST',
        body: '{}',
        headers: { 'content-type': 'application/json' },
        cookies: { [ACCESS_COOKIE]: OLD, [REFRESH_COOKIE]: 'r1' },
      }),
    )
    expect(response.status).toBe(401)
    expect(calls('/api/lead-form-submissions')).toHaveLength(1)
    expect(cookieValue(response, ACCESS_COOKIE)).toBe('')
  })

  it('keeps the cookies when Strapi is down', async () => {
    const { proxy } = setup(() => {
      throw new TypeError('fetch failed')
    })
    const response = await proxy(browserRequest('articles', { cookies: { [ACCESS_COOKIE]: jwt('x', -10), [REFRESH_COOKIE]: 'r1' } }))
    expect(response.status).toBe(502)
    expect(setCookies(response)).toEqual([])
  })
})

describe('BFF proxy: cookie flags', () => {
  it('writes httpOnly, Secure, SameSite=Lax cookies on https', async () => {
    const { proxy } = setup(strapi())
    const response = await proxy(browserRequest('articles', { cookies: { [ACCESS_COOKIE]: OLD, [REFRESH_COOKIE]: 'r1' } }))
    const [access, refresh] = [ACCESS_COOKIE, REFRESH_COOKIE].map((name) => setCookies(response).find((cookie) => cookie.startsWith(`${name}=`))!)
    for (const cookie of [access!, refresh!]) {
      expect(cookie).toContain('HttpOnly')
      expect(cookie).toContain('Secure')
      expect(cookie).toContain('SameSite=Lax')
      expect(cookie).toContain('Path=/')
    }
    // The access cookie lives as long as the token (about 15 minutes here).
    const maxAge = Number(/Max-Age=(\d+)/.exec(access!)?.[1])
    expect(maxAge).toBeGreaterThan(890)
    expect(maxAge).toBeLessThanOrEqual(900)
  })

  it('leaves out Secure on plain-http localhost (dev)', async () => {
    const { proxy } = setup(strapi())
    const response = await proxy(
      browserRequest('articles', { site: 'http://localhost:3000', cookies: { [ACCESS_COOKIE]: OLD, [REFRESH_COOKIE]: 'r1' } }),
    )
    for (const cookie of setCookies(response)) {
      expect(cookie).toContain('HttpOnly')
      expect(cookie).not.toContain('Secure')
    }
  })
})

describe('BFF proxy: what it refuses', () => {
  it('keeps token-issuing routes server-side', async () => {
    const { proxy, fetchMock } = setup(strapi())
    for (const path of ['auth/local', 'auth/local/register', 'auth/refresh', 'auth/logout', 'auth/google/callback', 'auth/magic-link/verify', 'connect/google', 'connect/google/callback', 'auth/oidc/google/authorize', 'auth/oidc/google/callback']) {
      const response = await proxy(browserRequest(path, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }))
      expect(response.status, path).toBe(404)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('keeps account deletion server-side (it ends the session), not the session user', async () => {
    const { proxy, calls } = setup(strapi())
    const cookies = { [ACCESS_COOKIE]: NEW, [REFRESH_COOKIE]: 'r1' }
    for (const path of ['auth/me', 'auth/%6De']) {
      expect((await proxy(browserRequest(path, { method: 'DELETE', cookies }))).status, path).toBe(404)
    }
    expect(calls('/api/auth/me')).toHaveLength(0)
    expect((await proxy(browserRequest('auth/me', { cookies }))).status).toBe(200)
    expect((await proxy(browserRequest('auth/me/export', { cookies }))).status).toBe(200)
    expect(calls('/api/auth/me')).toHaveLength(1)
  })

  it('does not leave /api', async () => {
    const { proxy, fetchMock } = setup(strapi())
    for (const path of ['%2e%2e/admin', 'articles/%2E%2E/%2e%2e/admin', 'a%2fb', 'a%5c..%5cadmin']) {
      // URL parsing already resolves some of these out of /api/strapi (404); the rest are refused (400).
      const response = await proxy(browserRequest(path))
      expect([400, 404], path).toContain(response.status)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses cross-site writes', async () => {
    const { proxy, fetchMock } = setup(strapi())
    const response = await proxy(browserRequest('articles', { method: 'POST', body: '{}', headers: { 'sec-fetch-site': 'cross-site' } }))
    expect(response.status).toBe(403)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses same-site writes from a sibling subdomain (CSRF: SameSite=Lax cookies ride along)', async () => {
    const { proxy, fetchMock } = setup(strapi())
    const cookies = { [ACCESS_COOKIE]: NEW, [REFRESH_COOKIE]: 'r1' }
    for (const path of ['auth/phone/link', 'auth/magic-link/link', 'auth/magic-link/send', 'requests']) {
      const response = await proxy(
        browserRequest(path, {
          method: 'POST',
          body: '{}',
          cookies,
          headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-site', origin: 'https://evil.site.example' },
        }),
      )
      expect(response.status, path).toBe(403)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('without Sec-Fetch-Site, a write needs an Origin of this host', async () => {
    const { proxy, fetchMock } = setup(strapi())
    const write = (headers: Record<string, string>) =>
      proxy(browserRequest('requests', { method: 'POST', body: '{}', fetchSite: null, headers: { 'content-type': 'application/json', ...headers } }))
    expect((await write({ origin: 'https://evil.site.example' })).status).toBe(403)
    expect((await write({ origin: 'null' })).status).toBe(403)
    expect((await write({})).status).toBe(403)
    expect(fetchMock).not.toHaveBeenCalled()
    // Behind the TLS ingress the server sees http://, the page says https: the host decides.
    expect((await write({ origin: SITE })).status).toBe(200)
    const ingress = await proxy(
      new Request('http://site.example/api/strapi/requests', {
        method: 'POST',
        body: '{}',
        headers: { 'content-type': 'application/json', origin: SITE },
      }),
    )
    expect(ingress.status).toBe(200)
  })

  it('a user-initiated request (Sec-Fetch-Site: none) and reads from anywhere pass', async () => {
    const { proxy } = setup(strapi())
    expect((await proxy(browserRequest('requests', { method: 'POST', body: '{}', fetchSite: 'none', headers: { 'content-type': 'application/json' } }))).status).toBe(200)
    expect((await proxy(browserRequest('articles', { fetchSite: 'cross-site' }))).status).toBe(200)
  })

  it('refuses writes whose body is not JSON (form posts need no preflight)', async () => {
    const { proxy, fetchMock } = setup(strapi())
    const cookies = { [ACCESS_COOKIE]: NEW }
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'text/plain; application/json']) {
      const response = await proxy(browserRequest('requests', { method: 'POST', body: 'a=b', cookies, headers: { 'content-type': type } }))
      expect(response.status, type).toBe(415)
    }
    const untyped = await proxy(browserRequest('requests', { method: 'POST', body: new Blob(['{}']), cookies, headers: { 'content-length': '2' } }))
    expect(untyped.status).toBe(415)
    expect(fetchMock).not.toHaveBeenCalled()
    for (const type of ['application/json', 'application/json; charset=utf-8', 'application/vnd.api+json']) {
      const response = await proxy(browserRequest('requests', { method: 'POST', body: '{}', cookies, headers: { 'content-type': type } }))
      expect(response.status, type).toBe(200)
    }
    // Multipart only to the upload routes: Strapi's upload and a form's file field.
    const multipart = { 'content-type': 'multipart/form-data; boundary=x' }
    expect((await proxy(browserRequest('forms/quote/submissions', { method: 'POST', body: 'x', cookies, headers: multipart }))).status).toBe(415)
    expect((await proxy(browserRequest('forms/quote/files', { method: 'POST', body: 'x', cookies, headers: multipart }))).status).toBe(200)
    // Cross-site or same-site, a multipart form post to them is still refused.
    for (const site of ['cross-site', 'same-site']) {
      expect((await proxy(browserRequest('forms/quote/files', { method: 'POST', body: 'x', fetchSite: site, cookies, headers: multipart }))).status).toBe(403)
    }
    // No body at all (DELETE, a bare POST) is fine.
    expect((await proxy(browserRequest('auth/sessions/abc', { method: 'DELETE', cookies }))).status).toBe(200)
  })

  it('keeps server-only routes server-side whatever the case, trailing or doubled slashes', async () => {
    const { proxy, fetchMock } = setup(strapi())
    const cookies = { [ACCESS_COOKIE]: NEW, [REFRESH_COOKIE]: 'r1' }
    const post = { method: 'POST', body: '{}', cookies, headers: { 'content-type': 'application/json' } }
    for (const path of [
      'auth/LOCAL',
      'auth/local/',
      'Auth/Local/Register',
      'auth//local',
      'auth/refresh//',
      '%61uth/local',
      'auth/Magic-Link/Verify/',
      'auth/phone/verify%2F',
      'Connect/google',
      'auth/OIDC/google/callback',
      'auth/Google/Callback/',
    ]) {
      const response = await proxy(browserRequest(path, post))
      expect([400, 404], path).toContain(response.status)
    }
    for (const path of ['auth/me/', 'AUTH/ME', 'auth//me']) {
      expect([400, 404], path).toContain((await proxy(browserRequest(path, { method: 'DELETE', cookies }))).status)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

/* A real HTTP server, so the upload goes through undici as a stream. */
describe('BFF proxy: streamed bodies', () => {
  let server: Server
  let upstream: string
  const received: { url?: string; headers: IncomingHttpHeaders; body: Buffer }[] = []

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => {
        received.push({ url: req.url, headers: req.headers, body: Buffer.concat(chunks) })
        if (req.headers.authorization !== `Bearer ${NEW}`) {
          res.writeHead(401, { 'content-type': 'application/json' }).end('{"data":null,"error":{"status":401}}')
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ size: Buffer.concat(chunks).length }))
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    upstream = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

  function upload(cookies: Record<string, string>) {
    const form = new FormData()
    form.append('files', new Blob([new Uint8Array(3 * 1024 * 1024).fill(7)], { type: 'image/png' }), 'big.png')
    form.append('fileInfo', JSON.stringify({ alternativeText: 'x' }))
    return browserRequest('upload', { method: 'POST', body: form, cookies })
  }

  it('streams a multipart upload to Strapi intact', async () => {
    received.length = 0
    const proxy = createStrapiProxy({ session: createStrapiSession({ upstream }) })
    const response = await proxy(upload({ [ACCESS_COOKIE]: NEW }))

    expect(response.status).toBe(200)
    const [request] = received
    expect(request!.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/)
    expect(request!.url).toBe('/api/upload')
    expect(request!.headers.authorization).toBe(`Bearer ${NEW}`)
    expect(request!.headers.cookie).toBeUndefined()
    const parsed = await new Response(new Uint8Array(request!.body), { headers: { 'content-type': request!.headers['content-type']! } }).formData()
    expect((parsed.get('files') as File).size).toBe(3 * 1024 * 1024)
    expect(parsed.get('fileInfo')).toBe(JSON.stringify({ alternativeText: 'x' }))
  })

  it("streams an upload with the browser's Content-Length (Strapi refuses a form file without one)", async () => {
    received.length = 0
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(1500 * 1024).fill(1)], { type: 'application/pdf' }), 'cv.pdf')
    const encoded = new Response(form)
    const bytes = new Uint8Array(await encoded.arrayBuffer())
    const proxy = createStrapiProxy({ session: createStrapiSession({ upstream }) })
    const response = await proxy(
      browserRequest('forms/job-application/files', {
        method: 'POST',
        body: bytes,
        headers: { 'content-type': encoded.headers.get('content-type')!, 'content-length': String(bytes.byteLength) },
        cookies: { [ACCESS_COOKIE]: NEW },
      }),
    )
    expect(response.status).toBe(200)
    expect(received[0]!.headers['content-length']).toBe(String(bytes.byteLength))
    expect(received[0]!.headers['transfer-encoding']).toBeUndefined()
  })

  it('refreshes on a 401 but does not replay a streamed body', async () => {
    received.length = 0
    const refreshFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith('/api/auth/refresh') ? Response.json({ jwt: NEW, refreshToken: 'r2' }) : fetch(input, init),
    )
    const proxy = createStrapiProxy({ session: createStrapiSession({ upstream, fetch: refreshFetch as typeof fetch }) })
    const response = await proxy(upload({ [ACCESS_COOKIE]: OLD, [REFRESH_COOKIE]: 'r1' }))

    expect(response.status).toBe(401)
    expect(received).toHaveLength(1)
    // The session is refreshed, so the client's retry goes through.
    expect(cookieValue(response, ACCESS_COOKIE)).toBe(NEW)
  })
})

/* A real HTTP server streaming Server-Sent Events (the workflow example's live status). */
describe('BFF proxy: event streams', () => {
  let server: Server
  let upstream: string
  let closed = 0

  beforeAll(async () => {
    server = createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' })
      res.write('event: status\ndata: {"status":"submitted"}\n\n')
      // Stays open like a real stream; the next event comes later.
      const timer = setTimeout(() => res.write('event: status\ndata: {"status":"in_review"}\n\n'), 200)
      req.on('close', () => {
        clearTimeout(timer)
        closed += 1
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    upstream = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

  it('passes events through as they come, untransformed, and closes upstream when the browser leaves', async () => {
    const proxy = createStrapiProxy({ session: createStrapiSession({ upstream }) })
    const browser = new AbortController()
    const response = await proxy(
      browserRequest('workflow-example/requests/abc/events', { cookies: { [ACCESS_COOKIE]: NEW }, signal: browser.signal }),
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toMatch(/^text\/event-stream/)
    expect(response.headers.get('cache-control')).toContain('no-transform')
    expect(response.headers.get('x-accel-buffering')).toBe('no')

    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    // Read while the upstream response is still open: nothing waits for its end.
    expect(decoder.decode((await reader.read()).value)).toContain('"submitted"')
    let next = ''
    while (!next.includes('in_review')) next += decoder.decode((await reader.read()).value)
    expect(closed).toBe(0)

    browser.abort()
    await reader.cancel().catch(() => {})
    await vi.waitFor(() => expect(closed).toBe(1))
  })
})

describe('BFF proxy: visitor reads cache', () => {
  function cached(handler: Handler) {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => handler(new URL(String(input)), init))
    const session = createStrapiSession({ upstream: STRAPI, fetch: fetchMock as typeof fetch })
    const readCache = createStrapiReadCache({ ttlSeconds: 60, maxEntries: 10, maxBytes: 1024 * 1024 })
    return { proxy: createStrapiProxy({ session, readCache }), fetchMock, readCache }
  }

  it('answers a visitor GET from the cache the second time', async () => {
    const { proxy, fetchMock, readCache } = cached(strapi())
    const first = await proxy(browserRequest('articles?page=2', { cookies: { cms_locale: 'fr' } }))
    expect(await first.json()).toEqual({ data: { path: '/api/articles', auth: false } })
    await vi.waitFor(() => expect(readCache.stats.entries).toBe(1))
    const second = await proxy(browserRequest('articles?page=2'))
    expect(await second.json()).toEqual({ data: { path: '/api/articles', auth: false } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('never caches a signed-in read nor serves it a visitor answer', async () => {
    const { proxy, fetchMock, readCache } = cached(strapi())
    await (await proxy(browserRequest('articles'))).json()
    await vi.waitFor(() => expect(readCache.stats.entries).toBe(1))
    const signedIn = await proxy(browserRequest('articles', { cookies: { [ACCESS_COOKIE]: NEW } }))
    expect(await signedIn.json()).toEqual({ data: { path: '/api/articles', auth: true } })
    expect(signedIn.headers.get('cache-control')).toBe('private, no-store')
    await (await proxy(browserRequest('auth/me'))).json()
    await (await proxy(browserRequest('auth/me'))).json()
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(readCache.stats.entries).toBe(1)
  })
})
