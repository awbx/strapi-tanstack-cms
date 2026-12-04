import '@tanstack/react-start/server-only'

import { getCookie, getRequestHeader, getRequestUrl, setCookie } from '@tanstack/react-start/server'

import { cookieOptions, isSecureRequest, OAUTH_NEXT_COOKIE, STRAPI_GRANT_COOKIES } from '@/lib/session/cookies'
import { nextUrlSchema } from '@/lib/session/next-url'
import {
  clearSession,
  establishSession,
  fetchStrapiAsUser,
  hasSessionCookies,
  strapiInternalUrl,
} from '@/lib/session/session.server'

import { createAuthActions } from './actions.server'

/* The auth actions bound to the current request's cookies (for server functions). */
export function requestAuthActions() {
  return createAuthActions({
    strapiUrl: strapiInternalUrl(),
    fetchAsUser: fetchStrapiAsUser,
    hasSession: hasSessionCookies,
    establishSession,
    clearSession,
    forwardedHeaders() {
      const userAgent = getRequestHeader('user-agent')
      const headers: Record<string, string> = {}
      if (userAgent) headers['user-agent'] = userAgent
      return headers
    },
    oauthSessionCookie() {
      const pairs = STRAPI_GRANT_COOKIES.flatMap((name) => {
        const value = getCookie(name)
        return value ? [`${name}=${value}`] : []
      })
      return pairs.length ? pairs.join('; ') : undefined
    },
    takeOAuthCallbackURL() {
      const value = nextUrlSchema.parse(getCookie(OAUTH_NEXT_COOKIE) || undefined)
      setCookie(OAUTH_NEXT_COOKIE, '', cookieOptions(isSecureRequest(getRequestUrl()), 0))
      return value
    },
  })
}
