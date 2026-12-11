import '@tanstack/react-start/server-only'

import { AUTH_FEATURES, isOidcProvider } from '@cms/shared'
import { getCookie, getRequestHeader, getRequestUrl, setCookie } from '@tanstack/react-start/server'

import {
  cookieOptions,
  grantCookieHeader,
  isSecureRequest,
  OAUTH_GRANT_COOKIES,
  OAUTH_GRANT_PATHS,
  OAUTH_NEXT_COOKIE,
} from '@/lib/session/cookies'
import { nextUrlSchema } from '@/lib/session/next-url'
import {
  clearSession,
  establishSession,
  fetchStrapiAsUser,
  hasSessionCookies,
  strapiInternalUrl,
  strapiSession,
} from '@/lib/session/session.server'

import { createAuthActions } from './actions.server'
import { createOAuthRelay, type OAuthRelay } from './oauth-relay.server'
import { PROFILE_SKIP_COOKIE } from './profile'
import { createProfileActions, skipCookieOptions } from './profile.server'

let relay: OAuthRelay | undefined

/* The OAuth relay (server routes /auth/social/$provider and /api/oauth/$provider/callback). */
export function oauthRelay() {
  relay ??= createOAuthRelay({
    strapiUrl: strapiInternalUrl(),
    strapiPublicUrl: process.env.STRAPI_PUBLIC_URL || process.env.VITE_STRAPI_URL || undefined,
    providers: AUTH_FEATURES.oauth,
    oidcProviders: AUTH_FEATURES.oauth.filter(isOidcProvider),
    session: strapiSession(),
  })
  return relay
}

/* The complete-profile actions bound to the current request's cookies (for server functions and loaders). */
export function requestProfileActions() {
  return createProfileActions({
    fetchAsUser: fetchStrapiAsUser,
    hasSession: hasSessionCookies,
    readSkipCookie: () => getCookie(PROFILE_SKIP_COOKIE) || undefined,
    writeSkipCookie(userId) {
      setCookie(PROFILE_SKIP_COOKIE, userId, skipCookieOptions(getRequestUrl()))
    },
    acceptLanguage: () => getRequestHeader('accept-language') || undefined,
  })
}

/* The auth actions bound to the current request's cookies (for server functions). */
export function requestAuthActions() {
  const secure = () => isSecureRequest(getRequestUrl())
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
      return grantCookieHeader((name) => getCookie(name) || undefined)
    },
    clearOAuthSession() {
      for (const name of Object.values(OAUTH_GRANT_COOKIES)) {
        for (const path of OAUTH_GRANT_PATHS) setCookie(name, '', { ...cookieOptions(secure(), 0), path })
      }
    },
    takeOAuthCallbackURL() {
      const value = nextUrlSchema.parse(getCookie(OAUTH_NEXT_COOKIE) || undefined)
      setCookie(OAUTH_NEXT_COOKIE, '', cookieOptions(secure(), 0))
      return value
    },
  })
}
