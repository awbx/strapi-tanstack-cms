import '@tanstack/react-start/server-only'

import { getCookie, getRequest, getRequestUrl, setCookie } from '@tanstack/react-start/server'

import {
  ACCESS_COOKIE,
  accessCookieMaxAge,
  cookieOptions,
  isSecureRequest,
  REFRESH_COOKIE,
  REFRESH_COOKIE_MAX_AGE,
  type SessionTokens,
} from './cookies'
import { caches } from '../cache/caches.server'
import { createStrapiProxy } from './proxy.server'
import { createStrapiSession, type SessionChange, type SessionCookies, type StrapiSession } from './strapi-session.server'

/*
 * The session as seen from Start's server (server functions, loaders during
 * SSR, server routes): the cookies of the current request, rewritten on the
 * current response.
 */

/** Strapi on the internal network. Server-only: never sent to the browser. */
export function strapiInternalUrl() {
  return process.env.STRAPI_INTERNAL_URL || process.env.VITE_STRAPI_URL || 'http://localhost:1337'
}

let shared: StrapiSession | undefined

/* One per server process, so concurrent requests of a session share one refresh. */
export function strapiSession() {
  shared ??= createStrapiSession({ upstream: strapiInternalUrl() })
  return shared
}

let sharedProxy: ReturnType<typeof createStrapiProxy> | undefined

export function strapiProxy() {
  sharedProxy ??= createStrapiProxy({ session: strapiSession(), readCache: caches().strapi })
  return sharedProxy
}

function secure() {
  return isSecureRequest(getRequestUrl())
}

/*
 * Cookies written during this request. getCookie() keeps returning what the
 * browser sent, so later calls in the same request read the rewritten tokens
 * from here instead of refreshing again.
 */
const written = new WeakMap<Request, SessionChange>()

function writeSessionCookies(change: SessionChange) {
  if (change === undefined) return
  written.set(getRequest(), change)
  if (change === null) {
    setCookie(ACCESS_COOKIE, '', cookieOptions(secure(), 0))
    setCookie(REFRESH_COOKIE, '', cookieOptions(secure(), 0))
    return
  }
  setCookie(ACCESS_COOKIE, change.jwt, cookieOptions(secure(), accessCookieMaxAge(change.jwt)))
  setCookie(REFRESH_COOKIE, change.refreshToken, cookieOptions(secure(), REFRESH_COOKIE_MAX_AGE))
}

/** The tokens of the current request (as rewritten so far). */
export function currentSessionTokens(): SessionCookies {
  const request = getRequest()
  if (written.has(request)) {
    const change = written.get(request)
    return change ? { jwt: change.jwt, refreshToken: change.refreshToken } : {}
  }
  return { jwt: getCookie(ACCESS_COOKIE) || undefined, refreshToken: getCookie(REFRESH_COOKIE) || undefined }
}

export function hasSessionCookies() {
  const tokens = currentSessionTokens()
  return Boolean(tokens.jwt || tokens.refreshToken)
}

/**
 * Starts a session from what a Strapi sign-in returned (`/auth/local`, magic
 * link or OTP verify, OAuth callback). For server functions only: the tokens
 * go into the cookies and are never returned to the browser.
 */
export function establishSession(tokens: SessionTokens) {
  writeSessionCookies(tokens)
}

export function clearSession() {
  writeSessionCookies(null)
}

/**
 * The Authorization header for Strapi on behalf of the current request's user,
 * refreshed first when the access token is missing or about to expire (and the
 * cookies rewritten). Empty when there is no session. For the server-side
 * `$api` middleware.
 */
export async function getServerAuthHeaders(): Promise<Record<string, string>> {
  const { jwt, change } = await strapiSession().ensureFresh(currentSessionTokens())
  writeSessionCookies(change)
  return jwt ? { Authorization: `Bearer ${jwt}` } : {}
}

/**
 * fetch() against Strapi as the current request's user: Bearer from the
 * cookies, refreshed and retried once on a 401, cookies rewritten or cleared.
 * `path` is below the Strapi origin, e.g. `/api/users/me`.
 */
export async function fetchStrapiAsUser(path: string, init: RequestInit = {}) {
  const session = strapiSession()
  const { response, change } = await session.send(`${session.base}${path}`, init, currentSessionTokens(), {
    replayable: !(init.body instanceof ReadableStream),
  })
  writeSessionCookies(change)
  return response
}
