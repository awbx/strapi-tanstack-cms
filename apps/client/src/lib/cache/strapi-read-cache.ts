import { ResponseCache, type CacheStatus } from './response-cache'

/**
 * Strapi reads made as a visitor (no session, no API token), kept in this
 * process for the page cache's TTL and dropped with it on publish. Shared by
 * the server-side `$api` (renders the page cache missed) and the BFF proxy
 * (client-side navigation of visitors who are not signed in): Strapi answers
 * every visitor's GET of the same URL the same way.
 *
 * Never: another method, a request with credentials (Authorization, cookies)
 * or conditional/range headers, the auth and user routes, or a response
 * that is not a 200 JSON without Set-Cookie and without a private
 * Cache-Control.
 */
const PERSONAL_ROUTES = /^\/api\/(auth|users|users-permissions|connect|e2e)(\/|$)/
const CREDENTIAL_HEADERS = ['authorization', 'cookie', 'range', 'if-match', 'if-none-match', 'if-modified-since', 'if-unmodified-since']

/** The key of a cacheable visitor read, or null. */
export function readCacheKey(url: string, method: string, headers: Headers): string | null {
  if (method.toUpperCase() !== 'GET') return null
  if (CREDENTIAL_HEADERS.some((name) => headers.has(name))) return null
  const { pathname } = new URL(url)
  if (!pathname.startsWith('/api/') || PERSONAL_ROUTES.test(pathname)) return null
  return `${url}|${headers.get('accept') ?? ''}|${headers.get('strapi-response-format') ?? ''}`
}

const storable = (response: Response) =>
  response.status === 200 &&
  (response.headers.get('content-type')?.includes('json') ?? false) &&
  !response.headers.has('set-cookie') &&
  !/\b(private|no-store)\b/i.test(response.headers.get('cache-control') ?? '')

export interface StrapiReadCacheOptions {
  ttlSeconds: number
  maxEntries: number
  maxBytes: number
  now?: () => number
}

export function createStrapiReadCache(options: StrapiReadCacheOptions) {
  const enabled = options.ttlSeconds > 0
  const cache = new ResponseCache({
    ttlMs: options.ttlSeconds * 1000,
    maxEntries: options.maxEntries,
    maxBytes: options.maxBytes,
    now: options.now,
  })
  return {
    enabled,
    get stats() {
      return cache.stats
    },
    purge: () => cache.purge(),
    /** `send()`'s response, or the stored one for the same visitor read. */
    async fetch(url: string, method: string, headers: Headers, send: () => Promise<Response>): Promise<{ response: Response; status: CacheStatus }> {
      const key = enabled ? readCacheKey(url, method, headers) : null
      if (!key) return { response: await send(), status: 'SKIP' }
      return cache.serve(key, 'GET', send, storable)
    },
  }
}

export type StrapiReadCache = ReturnType<typeof createStrapiReadCache>
