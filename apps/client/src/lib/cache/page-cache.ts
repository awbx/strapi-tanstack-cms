import { CONSENT_COOKIE, consentCacheKey } from '@/lib/consent/cookie'
import { ResponseCache, type CacheStatus } from './response-cache'

/**
 * The page cache: server-rendered HTML for visitors who are not signed in,
 * kept in this process for a short time (PAGE_CACHE_TTL) and dropped
 * whenever Strapi publishes (POST /api/revalidate). Also sets each page's
 * Cache-Control. See README "Caching".
 *
 * What a page's HTML depends on, and so what decides whether it is cached:
 * - the URL (locale prefix, query string) and the public origin (absolute
 *   links: X-Forwarded-Proto/Host): in the key;
 * - the site's own cookies (`cms_*`):
 *   - the language switch's choice and the dismissed announcement bar only
 *     change what a visitor sees: their values are in the key;
 *   - the cookie choices (`cms_consent`): the banner and consent-gated
 *     content; in the key as policy version and choices only (not the time
 *     or id), so there are a handful of variants. With no answer yet, the
 *     Sec-GPC header (it answers for the visitor) is in the key instead;
 *   - every other one (the session, preview mode, the profile skip, the
 *     OAuth return path, any added later) makes the response personal: never
 *     cached, `Cache-Control: private, no-store`;
 *   - other cookies (analytics) are not read by the app and are ignored;
 * - an Authorization header: personal too.
 * A response is stored only when it is a 200 HTML page with no Set-Cookie
 * and no Cache-Control of its own (preview mode sets `private, no-store`).
 */

/** `cms_*` cookies that change the page for everyone who has the same value. */
export const VARY_COOKIES = ['cms_locale', 'cms_banner_dismissed'] as const

const APP_COOKIE_PREFIX = 'cms_'

/* Never cached; their HTML is personal (sign-in, account), or the URL is (newsletter links' tokens). */
const PRIVATE_PATHS = [/^\/auth(\/|$)/, /^\/account(\/|$)/, /^(\/[a-z]{2})?\/newsletter\/(confirm|unsubscribe)\/?$/]
/* A form's page or embed (`/forms/<slug>`, `/fr/forms/<slug>/embed`). */
const FORM_PATH = /^(\/[a-z]{2,3}(-[A-Za-z0-9]{2,8})?)?\/forms\/[^/]+(\/embed)?\/?$/
/* Not pages: the BFF, server functions, metrics, runtime config. Their own headers apply. */
const PASS_THROUGH_PATHS = [/^\/api\//, /^\/_serverFn\//, /^\/metrics$/, /^\/app-config$/]

export type PagePolicy = { cache: true; key: string } | { cache: false; private: boolean }

function cookiePairs(header: string | null): [string, string][] {
  if (!header) return []
  const pairs: [string, string][] = []
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    const name = (index === -1 ? part : part.slice(0, index)).trim()
    if (name) pairs.push([name, index === -1 ? '' : part.slice(index + 1).trim()])
  }
  return pairs
}

function firstValue(header: string | null) {
  return header?.split(',')[0]?.trim() || undefined
}

/** Whether (and under which key) a request's page may come from the cache. */
export function pagePolicy(request: Request): PagePolicy {
  const method = request.method.toUpperCase()
  const url = new URL(request.url)
  if (PASS_THROUGH_PATHS.some((path) => path.test(url.pathname))) return { cache: false, private: false }
  if (method !== 'GET' && method !== 'HEAD') return { cache: false, private: false }
  if (PRIVATE_PATHS.some((path) => path.test(url.pathname))) return { cache: false, private: true }
  // An unlisted form's secret link (features/forms/page.ts).
  if (FORM_PATH.test(url.pathname) && url.searchParams.has('token')) return { cache: false, private: true }
  if (request.headers.has('authorization')) return { cache: false, private: true }

  const vary = new Map<string, string>()
  let consentCookie: string | null = null
  for (const [name, value] of cookiePairs(request.headers.get('cookie'))) {
    if (!name.startsWith(APP_COOKIE_PREFIX)) continue
    if (name === CONSENT_COOKIE) {
      consentCookie = value
      continue
    }
    if (!(VARY_COOKIES as readonly string[]).includes(name)) return { cache: false, private: true }
    if (value) vary.set(name, value)
  }

  const proto = firstValue(request.headers.get('x-forwarded-proto')) ?? url.protocol.replace(/:$/, '')
  const host = firstValue(request.headers.get('x-forwarded-host')) ?? url.host
  const consent = consentCacheKey(consentCookie, request.headers.get('sec-gpc'))
  const cookies = VARY_COOKIES.map((name) => `${name}=${vary.get(name) ?? ''}`).join(';') + (consent ? `;${CONSENT_COOKIE}=${consent}` : '')
  return { cache: true, key: `${proto}://${host}${url.pathname}${url.search}|${cookies}` }
}

export interface PageCacheOptions {
  /** Seconds a page is kept here and by shared caches (s-maxage); 0 turns the in-process cache off. */
  ttlSeconds: number
  /** Seconds a shared cache may serve a stale page while it refetches. */
  staleWhileRevalidateSeconds?: number
  maxEntries: number
  maxBytes: number
  now?: () => number
}

const isHtml = (response: Response) => response.headers.get('content-type')?.startsWith('text/html') ?? false
const isPrivate = (value: string | null) => !!value && /\b(private|no-store)\b/i.test(value)

/* Whatever sets a cookie is for that visitor alone. */
function guardSetCookie(response: Response): Response {
  if (!response.headers.has('set-cookie') || isPrivate(response.headers.get('cache-control'))) return response
  return withHeaders(response, { 'cache-control': 'private, no-store' })
}

function withHeaders(response: Response, set: Record<string, string>, append: Record<string, string> = {}): Response {
  let target = response
  try {
    for (const [name, value] of Object.entries(set)) target.headers.set(name, value)
    for (const [name, value] of Object.entries(append)) target.headers.append(name, value)
  } catch {
    // Immutable headers (a fetch() response passed through): copy it.
    target = new Response(response.body, response)
    for (const [name, value] of Object.entries(set)) target.headers.set(name, value)
    for (const [name, value] of Object.entries(append)) target.headers.append(name, value)
  }
  return target
}

export function createPageCache(options: PageCacheOptions) {
  const enabled = options.ttlSeconds > 0
  const swr = options.staleWhileRevalidateSeconds ?? 300
  const publicControl = enabled
    ? `public, max-age=0, s-maxage=${options.ttlSeconds}, stale-while-revalidate=${swr}`
    : 'public, max-age=0'
  const cache = new ResponseCache({
    ttlMs: options.ttlSeconds * 1000,
    maxEntries: options.maxEntries,
    maxBytes: options.maxBytes,
    now: options.now,
  })

  const storable = (response: Response) =>
    response.status === 200 &&
    isHtml(response) &&
    !response.headers.has('set-cookie') &&
    !response.headers.has('cache-control') &&
    !response.headers.has('content-encoding')

  /* A public page's headers: browsers revalidate, shared caches keep it for the TTL. */
  const decorate = (response: Response, status: CacheStatus) => {
    if (status === 'HIT' || storable(response)) return withHeaders(response, { 'cache-control': publicControl, 'x-cache': status }, { vary: 'Cookie, Sec-GPC' })
    return guardSetCookie(response)
  }

  return {
    enabled,
    get stats() {
      return cache.stats
    },
    purge: () => cache.purge(),
    async handle(request: Request, next: (request: Request) => Promise<Response>): Promise<Response> {
      const policy = pagePolicy(request)
      if (!policy.cache) {
        const response = await next(request)
        if (policy.private && isHtml(response)) {
          return withHeaders(response, { 'cache-control': 'private, no-store', 'x-cache': 'BYPASS' }, { vary: 'Cookie' })
        }
        return guardSetCookie(response)
      }
      if (!enabled) return decorate(await next(request), 'SKIP')
      const { response, status } = await cache.serve(policy.key, request.method.toUpperCase(), () => next(request), storable)
      return decorate(response, status)
    },
  }
}

export type PageCache = ReturnType<typeof createPageCache>
