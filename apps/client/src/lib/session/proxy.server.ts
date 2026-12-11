import '@tanstack/react-start/server-only'

import { ACCESS_COOKIE, isSecureRequest, parseCookies, REFRESH_COOKIE, sessionSetCookies } from './cookies'
import { type StrapiSession, StrapiUnavailableError } from './strapi-session.server'
import type { StrapiReadCache } from '../cache/strapi-read-cache'

/*
 * The browser's way to Strapi: /api/strapi/<path> → STRAPI_INTERNAL_URL/api/<path>.
 * The session cookies become `Authorization: Bearer`; nothing else from the
 * browser's cookies, and none of Strapi's, crosses the proxy. Bodies stream
 * both ways, so multipart uploads go through without being buffered.
 */

/** Request headers passed on to Strapi. Everything else (cookie, authorization, host, hop-by-hop) stays here. */
const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'accept-language',
  'content-type',
  'if-match',
  'if-none-match',
  'if-modified-since',
  'if-unmodified-since',
  'range',
  'strapi-response-format',
  'x-request-id',
  'x-forwarded-for',
  'x-real-ip',
]

/*
 * Response headers dropped: hop-by-hop ones, Strapi's own cookies, and the
 * encoding/length of a body fetch has already decoded.
 */
const DROPPED_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'set-cookie',
  'content-encoding',
  'content-length',
])

/*
 * Routes whose responses carry tokens (or end the session). The browser never
 * gets tokens: sign-in, verify, refresh and sign-out are server functions that
 * keep them in the cookies.
 */
const SERVER_ONLY_ROUTES = [
  /^auth\/local(\/register)?$/,
  /^auth\/refresh$/,
  /^auth\/logout$/,
  /^auth\/reset-password$/,
  /^auth\/change-password$/,
  /^auth\/magic-link\/verify$/,
  /^auth\/phone\/verify$/,
  /^auth\/[^/]+\/callback$/,
  // The OAuth grant flow runs through the OAuth relay (lib/auth/oauth-relay.server.ts), never the proxy.
  /^connect\//,
  // OpenID Connect: the authorize step answers with a sealed transaction, the callback with tokens.
  /^auth\/oidc\//,
]

/*
 * Same idea per method: deleting the account (DELETE /auth/me) ends the
 * session, so it is a server function that clears the cookies with it
 * (deleteAccountFn). GET /auth/me stays open.
 */
const SERVER_ONLY_METHOD_ROUTES: Array<{ method: string; route: RegExp }> = [{ method: 'DELETE', route: /^auth\/me$/ }]

/* Above this, or for uploads, the body is streamed (and a 401 cannot be retried). */
const MAX_BUFFERED_BODY = 1024 * 1024

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export interface StrapiProxyOptions {
  session: StrapiSession
  /** Where the proxy is mounted. */
  prefix?: string
  /** Visitors' GETs (no session) answered from here when cached (lib/cache). */
  readCache?: StrapiReadCache
}

function strapiError(status: number, name: string, message: string) {
  return Response.json({ data: null, error: { status, name, message, details: {} } }, { status })
}

/** The upstream URL for an encoded path below /api, or null when it would leave Strapi's /api. */
export function upstreamUrl(base: string, path: string, search: string) {
  const segments = path.split('/')
  for (const segment of segments) {
    let decoded: string
    try {
      decoded = decodeURIComponent(segment)
    } catch {
      return null
    }
    if (decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\')) return null
  }
  const url = new URL(`${base}/api/${path}`)
  if (url.origin !== new URL(base).origin || !url.pathname.startsWith('/api/')) return null
  url.search = search
  return url
}

function isStreamedBody(request: Request) {
  const type = request.headers.get('content-type') ?? ''
  if (type.startsWith('multipart/') || type === 'application/octet-stream') return true
  const length = Number(request.headers.get('content-length') ?? Number.NaN)
  // Unknown length (chunked) is streamed too.
  return !Number.isFinite(length) || length > MAX_BUFFERED_BODY
}

export function createStrapiProxy({ session, prefix = '/api/strapi/', readCache }: StrapiProxyOptions) {
  return async function proxy(request: Request): Promise<Response> {
    // The raw (still percent-encoded) path, not the router's decoded splat.
    const { pathname, search } = new URL(request.url)
    if (!pathname.startsWith(prefix)) return strapiError(404, 'NotFoundError', 'Not Found')
    const path = pathname.slice(prefix.length)
    const url = upstreamUrl(session.base, path, search)
    if (!url) return strapiError(400, 'BadRequestError', 'Invalid path')
    if (SERVER_ONLY_ROUTES.some((route) => route.test(decodeURIComponent(path)))) {
      return strapiError(404, 'NotFoundError', 'Not Found')
    }

    const method = request.method.toUpperCase()
    if (SERVER_ONLY_METHOD_ROUTES.some((entry) => entry.method === method && entry.route.test(decodeURIComponent(path)))) {
      return strapiError(404, 'NotFoundError', 'Not Found')
    }
    // SameSite=Lax already keeps the cookies off cross-site POSTs; this refuses them outright.
    if (!SAFE_METHODS.has(method) && request.headers.get('sec-fetch-site') === 'cross-site') {
      return strapiError(403, 'ForbiddenError', 'Cross-site request refused')
    }

    const headers = new Headers()
    for (const name of FORWARDED_REQUEST_HEADERS) {
      const value = request.headers.get(name)
      if (value !== null) headers.set(name, value)
    }

    let body: BodyInit | null = null
    let replayable = true
    if (method !== 'GET' && method !== 'HEAD' && request.body) {
      if (isStreamedBody(request)) {
        body = request.body
        replayable = false
        // The declared length goes along: Strapi refuses uploads without one (forms-body-limit), and fetch would send the stream chunked.
        const length = request.headers.get('content-length')
        if (length && /^\d+$/.test(length)) headers.set('content-length', length)
      } else {
        body = await request.arrayBuffer()
      }
    }

    const cookies = parseCookies(request.headers.get('cookie'))
    const tokens = { jwt: cookies.get(ACCESS_COOKIE) || undefined, refreshToken: cookies.get(REFRESH_COOKIE) || undefined }
    const hasSession = Boolean(tokens.jwt || tokens.refreshToken)

    const send = () =>
      session.send(
        url.toString(),
        // duplex is required by fetch for a streamed body.
        {
          method,
          headers,
          body,
          redirect: 'manual',
          // The browser going away aborts the upstream call (a long-lived event stream included).
          signal: request.signal,
          ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
        } as RequestInit,
        tokens,
        { replayable },
      )

    let result: Awaited<ReturnType<StrapiSession['send']>>
    try {
      if (readCache && !hasSession && method === 'GET') {
        // A visitor's read: the same for every visitor, so possibly cached.
        let change: Awaited<ReturnType<StrapiSession['send']>>['change']
        const { response } = await readCache.fetch(url.toString(), method, headers, async () => {
          const sent = await send()
          change = sent.change
          return sent.response
        })
        result = { response, change }
      } else {
        result = await send()
      }
    } catch (error) {
      if (error instanceof StrapiUnavailableError) {
        return strapiError(502, 'BadGatewayError', 'Strapi is unavailable')
      }
      throw error
    }

    const { response, change } = result
    const responseHeaders = new Headers()
    response.headers.forEach((value, name) => {
      if (!DROPPED_RESPONSE_HEADERS.has(name.toLowerCase())) responseHeaders.append(name, value)
    })
    if (hasSession) {
      // Answers depend on who asks: never kept by a shared cache.
      responseHeaders.set('cache-control', 'private, no-store')
      responseHeaders.append('vary', 'cookie')
    }
    if (response.headers.get('content-type')?.startsWith('text/event-stream')) {
      // Server-Sent Events: never cached nor transformed (compressed, buffered) on the way.
      responseHeaders.set('cache-control', 'private, no-cache, no-store, no-transform')
    }
    if (change !== undefined) {
      for (const cookie of sessionSetCookies(change, isSecureRequest(request.url))) {
        responseHeaders.append('set-cookie', cookie)
      }
    }

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    })
  }
}
