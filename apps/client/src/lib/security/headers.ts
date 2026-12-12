/**
 * The site's security headers (README "Security headers"), set by the server
 * entry (src/server.ts) on every response, behind nginx (compose) or not:
 *
 * - `X-Content-Type-Options: nosniff`, `Referrer-Policy:
 *   strict-origin-when-cross-origin` and a `Permissions-Policy` that turns off
 *   what the site never uses. Geolocation stays on for the site itself: a
 *   form's map field offers "use my location". Image capture is a file input
 *   (`capture`), which needs no camera permission.
 * - On HTML pages, a Content-Security-Policy: scripts from the site itself,
 *   or inline with the request's nonce (the router puts it on every script
 *   it renders: hydration, the theme script), plus the analytics provider's
 *   and Turnstile's origins. `frame-ancestors` (the Strapi admin's preview)
 *   comes from lib/preview/frame-ancestors.ts.
 *
 * CONTENT_SECURITY_POLICY=report-only sends it as
 * Content-Security-Policy-Report-Only (to try a new third party); `off` drops
 * it. Development (Vite's dev server) sends none: Vite injects its own inline
 * scripts.
 */

export type CspMode = 'enforce' | 'report-only' | 'off'

export const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(self), payment=(), usb=()'
export const REFERRER_POLICY = 'strict-origin-when-cross-origin'

type Env = Record<string, string | undefined>

export function cspMode(env: Env): CspMode {
  const value = env.CONTENT_SECURITY_POLICY?.trim().toLowerCase()
  if (value === 'off' || value === 'false') return 'off'
  if (value === 'report-only') return 'report-only'
  return 'enforce'
}

function originOf(value: string | undefined): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined
  } catch {
    return undefined
  }
}

const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

/** Where the analytics provider loads its script from and sends its hits to. */
function analyticsOrigins(env: Env): { script: string[]; connect: string[]; img: string[] } {
  const provider = env.ANALYTICS_PROVIDER?.trim().toLowerCase()
  const own = originOf(env.ANALYTICS_SCRIPT_URL)
  switch (provider) {
    case 'plausible': {
      const origin = own ?? 'https://plausible.io'
      return { script: [origin], connect: [origin], img: [] }
    }
    case 'umami':
      return own ? { script: [own], connect: [own], img: [] } : { script: [], connect: [], img: [] }
    case 'ga4': {
      // Google's documented CSP for GA4 (developers.google.com/tag-platform/security/guides/csp).
      const google = ['https://*.googletagmanager.com', 'https://*.google-analytics.com', 'https://*.analytics.google.com']
      return { script: [own ?? 'https://*.googletagmanager.com'], connect: [...google, ...(own ? [own] : [])], img: google }
    }
    default:
      return { script: [], connect: [], img: [] }
  }
}

export const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com'
export const YOUTUBE_ORIGIN = 'https://www.youtube-nocookie.com'
/** A form's map field (OpenStreetMap tiles). */
export const MAP_TILES_ORIGIN = 'https://tile.openstreetmap.org'

const unique = (values: (string | undefined)[]) => [...new Set(values.filter((value): value is string => !!value))]

/**
 * The page's policy, without frame-ancestors (added by withFrameAncestors).
 * Uploads come from Strapi's public URL, the site's own /uploads/ (a bucket
 * behind the site's host, S3 storage) or IMAGE_SOURCES.
 */
export function contentSecurityPolicy(nonce: string, env: Env): string {
  const analytics = analyticsOrigins(env)
  const uploads = unique([originOf(env.STRAPI_PUBLIC_URL), originOf(env.VITE_STRAPI_URL), ...list(env.IMAGE_SOURCES).map(originOf)])
  const sentry = originOf(env.PUBLIC_SENTRY_DSN)
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", `'nonce-${nonce}'`, TURNSTILE_ORIGIN, ...analytics.script]],
    // Tailwind's stylesheet is a file; components set style attributes (and
    // the chart its <style>), which a nonce cannot cover.
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:', ...uploads, MAP_TILES_ORIGIN, ...analytics.img]],
    ['media-src', ["'self'", 'blob:', ...uploads]],
    ['font-src', ["'self'", 'data:']],
    ['connect-src', unique(["'self'", sentry, ...analytics.connect])],
    ['frame-src', [TURNSTILE_ORIGIN, YOUTUBE_ORIGIN]],
    ['worker-src', ["'self'", 'blob:']],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
  ]
  return directives.map(([name, sources]) => `${name} ${unique(sources).join(' ')}`).join('; ')
}

/** A nonce for one response: 128 random bits, base64. */
export function createNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return btoa(String.fromCharCode(...bytes))
}

function setHeaders(response: Response, set: Record<string, string>): Response {
  const missing = Object.entries(set).filter(([name]) => !response.headers.has(name))
  if (missing.length === 0) return response
  try {
    for (const [name, value] of missing) response.headers.set(name, value)
    return response
  } catch {
    // Immutable headers (a fetch() response passed through): copy it.
    const copy = new Response(response.body, response)
    for (const [name, value] of missing) copy.headers.set(name, value)
    return copy
  }
}

/** The headers every response gets (a header the response already has is kept). */
export function withSecurityHeaders(response: Response): Response {
  return setHeaders(response, {
    'x-content-type-options': 'nosniff',
    'referrer-policy': REFERRER_POLICY,
    'permissions-policy': PERMISSIONS_POLICY,
  })
}

/**
 * The page's Content-Security-Policy on an HTML response (before
 * withFrameAncestors, which appends to it). A response with a policy of its
 * own keeps it.
 */
export function withContentSecurityPolicy(response: Response, policy: string, mode: CspMode): Response {
  if (mode === 'off') return response
  if (!response.headers.get('content-type')?.startsWith('text/html')) return response
  if (response.headers.has('content-security-policy') || response.headers.has('content-security-policy-report-only')) return response
  if (mode === 'enforce') return setHeaders(response, { 'content-security-policy': policy })
  return setHeaders(response, { 'content-security-policy-report-only': policy })
}
