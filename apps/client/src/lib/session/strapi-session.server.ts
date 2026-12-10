import '@tanstack/react-start/server-only'

import { secondsUntilExpiry, type SessionTokens } from './cookies'

/*
 * Talks to Strapi on behalf of a signed-in user: puts the access token in
 * `Authorization: Bearer`, refreshes it through users-permissions
 * (`jwtManagement: 'refresh'`, POST /api/auth/refresh) when it is missing,
 * about to expire or rejected with a 401, and reports how the session changed
 * so the caller can rewrite the cookies. Framework-free: the BFF route and the
 * server functions share it, and tests drive it with a mock fetch.
 */

export interface StrapiSessionOptions {
  /** Strapi's origin, without /api (STRAPI_INTERNAL_URL). */
  upstream: string
  fetch?: typeof fetch
  /** Refresh ahead when the access token expires within this many seconds. */
  refreshAheadSeconds?: number
  now?: () => number
}

/** The tokens a request carries; either may be missing. */
export interface SessionCookies {
  jwt?: string
  refreshToken?: string
}

/**
 * undefined: unchanged. SessionTokens: refreshed, write them. null: the
 * session is gone (refresh rejected), clear the cookies.
 */
export type SessionChange = SessionTokens | null | undefined

export interface SendOptions {
  /**
   * The body can be sent again. A streamed body (uploads) cannot: a 401 still
   * refreshes the session, but the 401 is returned instead of retried.
   */
  replayable: boolean
}

export class StrapiUnavailableError extends Error {
  override name = 'StrapiUnavailableError'
}

export function createStrapiSession({
  upstream,
  fetch: fetcher = globalThis.fetch,
  refreshAheadSeconds = 30,
  now = Date.now,
}: StrapiSessionOptions) {
  const base = upstream.replace(/\/+$/, '')

  /*
   * One refresh per refresh token at a time: concurrent requests of a session
   * await the same call. Strapi rotates the refresh token on every refresh, so
   * parallel refreshes would race each other.
   */
  const inFlight = new Map<string, Promise<SessionTokens | null>>()

  async function callRefresh(refreshToken: string): Promise<SessionTokens | null> {
    let response: Response
    try {
      response = await fetcher(`${base}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ refreshToken }),
      })
    } catch (error) {
      throw new StrapiUnavailableError('Strapi refresh failed', { cause: error })
    }
    // Rejected (invalid, revoked, idle or max lifespan elapsed): the session is over.
    if (response.status === 400 || response.status === 401 || response.status === 403 || response.status === 404) {
      await response.body?.cancel()
      return null
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new StrapiUnavailableError(`Strapi refresh answered ${response.status}`)
    }
    const body = (await response.json()) as { jwt?: unknown; refreshToken?: unknown }
    if (typeof body.jwt !== 'string') return null
    return {
      jwt: body.jwt,
      // Strapi returns the rotated token; keep the old one if it ever does not.
      refreshToken: typeof body.refreshToken === 'string' ? body.refreshToken : refreshToken,
    }
  }

  function refresh(refreshToken: string) {
    let pending = inFlight.get(refreshToken)
    if (!pending) {
      pending = callRefresh(refreshToken).finally(() => inFlight.delete(refreshToken))
      inFlight.set(refreshToken, pending)
    }
    return pending
  }

  function needsRefresh(jwt: string | undefined) {
    if (!jwt) return true
    const left = secondsUntilExpiry(jwt, now())
    return left !== undefined && left <= refreshAheadSeconds
  }

  /**
   * The access token to use now: refreshed first when it is missing or about
   * to expire and a refresh token is there to do it.
   */
  async function ensureFresh(cookies: SessionCookies): Promise<{ jwt?: string; change: SessionChange; refreshed: boolean }> {
    if (!cookies.refreshToken || !needsRefresh(cookies.jwt)) {
      return { jwt: cookies.jwt, change: undefined, refreshed: false }
    }
    const tokens = await refresh(cookies.refreshToken)
    return { jwt: tokens?.jwt, change: tokens, refreshed: true }
  }

  /**
   * Sends `init` to `url` (a full Strapi URL) as the session's user. `init`
   * headers must already be the ones meant for Strapi (no browser cookies).
   */
  async function send(
    url: string,
    init: RequestInit,
    cookies: SessionCookies,
    { replayable }: SendOptions,
  ): Promise<{ response: Response; change: SessionChange }> {
    const fresh = await ensureFresh(cookies)
    let change = fresh.change

    const attempt = (jwt: string | undefined) => {
      const headers = new Headers(init.headers)
      if (jwt) headers.set('authorization', `Bearer ${jwt}`)
      else headers.delete('authorization')
      return fetcher(url, { ...init, headers })
    }

    let response: Response
    try {
      response = await attempt(fresh.jwt)
    } catch (error) {
      throw new StrapiUnavailableError('Strapi request failed', { cause: error })
    }

    if (response.status !== 401 || !fresh.jwt) return { response, change }

    /*
     * The session is over (rejected, and no refresh token or the refresh was
     * refused): a read is answered as a visitor's, so a dead session never
     * hides public content; the cookies are cleared with it. Writes keep the
     * 401, never replayed without the user.
     */
    const asVisitor = async () => {
      const method = (init.method ?? 'GET').toUpperCase()
      if (!replayable || (method !== 'GET' && method !== 'HEAD')) return response
      await response.body?.cancel()
      try {
        return await attempt(undefined)
      } catch (error) {
        throw new StrapiUnavailableError('Strapi request failed', { cause: error })
      }
    }

    // A token that was just issued and is still rejected is not a token problem.
    if (fresh.refreshed) return { response, change }
    // Rejected, and nothing to refresh it with: the session is over.
    if (!cookies.refreshToken) return { response: await asVisitor(), change: null }

    // Refresh once and retry.
    const tokens = await refresh(cookies.refreshToken)
    change = tokens
    if (!tokens) return { response: await asVisitor(), change }
    if (!replayable) return { response, change }

    await response.body?.cancel()
    try {
      response = await attempt(tokens.jwt)
    } catch (error) {
      throw new StrapiUnavailableError('Strapi request failed', { cause: error })
    }
    return { response, change }
  }

  return { base, refresh, ensureFresh, send }
}

export type StrapiSession = ReturnType<typeof createStrapiSession>
