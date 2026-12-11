/*
 * The session cookies the Start server keeps for a signed-in user: Strapi's
 * short-lived access token and its refresh token. httpOnly, so no browser
 * script can read them; only the BFF (/api/strapi) and server functions do.
 */
export const ACCESS_COOKIE = 'cms_access'
export const REFRESH_COOKIE = 'cms_refresh'

/*
 * Where to go after an OAuth sign-in (a local path), kept across the
 * provider's redirects.
 */
export const OAUTH_NEXT_COOKIE = 'cms_oauth_next'
export const OAUTH_NEXT_MAX_AGE = 10 * 60

/*
 * Strapi's grant session (its koa session cookies: the OAuth state, then the
 * provider's answer), kept by the OAuth relay under the site's own names
 * while a sign-in is under way. The browser never sees Strapi's cookies or
 * origin. Sent only to the relay (/api/oauth/…) and to server functions,
 * where `socialCallback` hands it back to Strapi and clears it.
 */
export const OAUTH_GRANT_COOKIES = { 'koa.sess': 'cms_oauth_sess', 'koa.sess.sig': 'cms_oauth_sess_sig' } as const
export type StrapiGrantCookie = keyof typeof OAUTH_GRANT_COOKIES
export const OAUTH_GRANT_MAX_AGE = 10 * 60
/** The relay's routes and TanStack Start's server functions (`serverFns.base`). */
export const OAUTH_GRANT_PATHS = ['/api/oauth', '/_serverFn'] as const

/** Set-Cookie values keeping Strapi's grant session (or clearing it, null), on every path that reads it. */
export function grantSetCookies(grant: Partial<Record<StrapiGrantCookie, string>> | null, secure: boolean) {
  return (Object.keys(OAUTH_GRANT_COOKIES) as StrapiGrantCookie[]).flatMap((strapiName) =>
    OAUTH_GRANT_PATHS.map((path) => {
      const value = grant?.[strapiName]
      const options = { ...cookieOptions(secure, value ? OAUTH_GRANT_MAX_AGE : 0), path }
      return serializeCookie(OAUTH_GRANT_COOKIES[strapiName], value ?? '', options)
    }),
  )
}

/*
 * OpenID Connect sign-ins (microsoft, google, oidc) keep Strapi's sealed
 * transaction (state, nonce, PKCE verifier; opaque here) under the grant
 * session's cookie name, sent only to the relay's callback, for as long.
 * Same cookie inventory entry: one sign-in under way at a time either way.
 */
export const OAUTH_TRANSACTION_COOKIE = OAUTH_GRANT_COOKIES['koa.sess']
export const OAUTH_TRANSACTION_PATH = '/api/oauth'

/** Set-Cookie values keeping an OpenID Connect transaction (or clearing it, null), and no grant session. */
export function transactionSetCookies(transaction: string | null, secure: boolean) {
  const clear = (name: string, path: string) => serializeCookie(name, '', { ...cookieOptions(secure, 0), path })
  return [
    ...OAUTH_GRANT_PATHS.filter((path) => path !== OAUTH_TRANSACTION_PATH).map((path) => clear(OAUTH_TRANSACTION_COOKIE, path)),
    ...OAUTH_GRANT_PATHS.map((path) => clear(OAUTH_GRANT_COOKIES['koa.sess.sig'], path)),
    serializeCookie(OAUTH_TRANSACTION_COOKIE, transaction ?? '', {
      ...cookieOptions(secure, transaction ? OAUTH_GRANT_MAX_AGE : 0),
      path: OAUTH_TRANSACTION_PATH,
    }),
  ]
}

/** Strapi's grant session as a Cookie header for Strapi, from the site's cookies (`read(name)`), if any. */
export function grantCookieHeader(read: (name: string) => string | undefined) {
  const pairs = (Object.keys(OAUTH_GRANT_COOKIES) as StrapiGrantCookie[]).flatMap((strapiName) => {
    const value = read(OAUTH_GRANT_COOKIES[strapiName])
    return value ? [`${strapiName}=${value}`] : []
  })
  return pairs.length ? pairs.join('; ') : undefined
}

/* Strapi decides how long a refresh token is valid; the cookie only has to outlive it. */
export const REFRESH_COOKIE_MAX_AGE = 60 * 60 * 24 * 30

export interface SessionTokens {
  jwt: string
  refreshToken: string
}

export interface CookieOptions {
  httpOnly: boolean
  secure: boolean
  /* 'none' (with Secure) only for cookies read inside a cross-site iframe (preview). */
  sameSite: 'lax' | 'none'
  path: string
  maxAge?: number
  /* CHIPS: kept per top-level site, so browsers blocking third-party cookies still keep it. */
  partitioned?: boolean
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Local dev hosts: loopback, and the reserved .localhost and .test names (RFC 2606, 6761), never public. */
function isLocalHost(hostname: string) {
  return LOCAL_HOSTS.has(hostname) || hostname.endsWith('.localhost') || hostname.endsWith('.test')
}

/*
 * Secure everywhere except plain http on a local dev host (vite dev on
 * localhost, `pnpm dev:serve` on http://dev.test), where browsers drop a
 * Secure cookie. Behind the TLS-terminating ingress the request URL is not a
 * local host, so it stays Secure there.
 */
export function isSecureRequest(url: string | URL) {
  const { protocol, hostname } = new URL(url)
  return !(protocol === 'http:' && isLocalHost(hostname))
}

export function cookieOptions(secure: boolean, maxAge?: number): CookieOptions {
  return { httpOnly: true, secure, sameSite: 'lax', path: '/', ...(maxAge === undefined ? {} : { maxAge }) }
}

/** Seconds until the JWT's `exp`, or undefined when it has none (or is not a JWT). */
export function secondsUntilExpiry(jwt: string, now = Date.now()) {
  const exp = jwtExpiry(jwt)
  return exp === undefined ? undefined : Math.floor(exp - now / 1000)
}

/*
 * Reads `exp` without verifying the signature: only used to decide whether to
 * refresh before calling Strapi, which verifies the token itself.
 */
export function jwtExpiry(jwt: string): number | undefined {
  const payload = jwt.split('.')[1]
  if (!payload) return undefined
  try {
    const json: unknown = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    const exp = (json as { exp?: unknown }).exp
    return typeof exp === 'number' ? exp : undefined
  } catch {
    return undefined
  }
}

/** The access cookie lives as long as the token; a browser then drops it on its own. */
export function accessCookieMaxAge(jwt: string, now = Date.now()) {
  const seconds = secondsUntilExpiry(jwt, now)
  return seconds === undefined ? undefined : Math.max(seconds, 0)
}

export function serializeCookie(name: string, value: string, options: CookieOptions) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${options.path}`]
  if (options.maxAge !== undefined) parts.push(`Max-Age=${options.maxAge}`)
  if (options.httpOnly) parts.push('HttpOnly')
  if (options.secure) parts.push('Secure')
  parts.push(options.sameSite === 'none' ? 'SameSite=None' : 'SameSite=Lax')
  if (options.partitioned) parts.push('Partitioned')
  return parts.join('; ')
}

export function parseCookies(header: string | null | undefined) {
  const cookies = new Map<string, string>()
  for (const pair of header?.split(';') ?? []) {
    const index = pair.indexOf('=')
    if (index === -1) continue
    const name = pair.slice(0, index).trim()
    if (!name || cookies.has(name)) continue
    try {
      cookies.set(name, decodeURIComponent(pair.slice(index + 1).trim()))
    } catch {
      cookies.set(name, pair.slice(index + 1).trim())
    }
  }
  return cookies
}

/** Set-Cookie values writing a session (tokens) or clearing it (null). */
export function sessionSetCookies(tokens: SessionTokens | null, secure: boolean, now = Date.now()) {
  if (!tokens) {
    return [
      serializeCookie(ACCESS_COOKIE, '', cookieOptions(secure, 0)),
      serializeCookie(REFRESH_COOKIE, '', cookieOptions(secure, 0)),
    ]
  }
  return [
    serializeCookie(ACCESS_COOKIE, tokens.jwt, cookieOptions(secure, accessCookieMaxAge(tokens.jwt, now))),
    serializeCookie(REFRESH_COOKIE, tokens.refreshToken, cookieOptions(secure, REFRESH_COOKIE_MAX_AGE)),
  ]
}
