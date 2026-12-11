/**
 * Redirects managed in Strapi (README "Redirects"), applied by the server
 * entry before the page cache and the router (src/server.ts):
 *
 * - GET and HEAD only, never /api, server functions, assets, /admin and the
 *   other reserved paths (`@cms/shared/redirects`);
 * - 301 and 302 answer with the target, the visitor's query string kept;
 * - 410 renders the site's "gone" page (the root route reads GONE_HEADER),
 *   with status 410 and `X-Robots-Tag: noindex`.
 *
 * Framework-free: the table loader is redirects.server.ts.
 */
import { findRedirect, isReservedRedirectPath, normalizePath, redirectLocation, type RedirectRule } from '@cms/shared/redirects'

/** Set by the server entry on a request whose path is gone (410); the root route renders the "gone" page. */
export const GONE_HEADER = 'x-cms-gone'

/** Whether the table can apply to a request at all (checked before it is loaded). */
export function mayRedirect(request: Request): boolean {
  const method = request.method.toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') return false
  return !isReservedRedirectPath(normalizePath(new URL(request.url).pathname))
}

/**
 * The request as the app sees it: GONE_HEADER set when the path is gone, and
 * never as the visitor sent it (a visitor could otherwise have a "gone" page
 * rendered, and cached, for a live one).
 */
export function withGoneHeader(request: Request, gone: boolean): Request {
  if (!gone && !request.headers.has(GONE_HEADER)) return request
  // Only pages read it: GET and HEAD, which have no body to carry over.
  const method = request.method.toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') return request
  const headers = new Headers(request.headers)
  if (gone) headers.set(GONE_HEADER, '1')
  else headers.delete(GONE_HEADER)
  // From its parts: the server's request object may not be the runtime's own Request class.
  return new Request(request.url, { method, headers, signal: request.signal })
}

export type RedirectOutcome = { kind: 'redirect'; status: 301 | 302; location: string } | { kind: 'gone' } | null

/** What a request gets from the table: a redirect, "gone", or nothing (the page as usual). */
export function redirectOutcome(table: ReadonlyMap<string, RedirectRule>, request: Request): RedirectOutcome {
  if (!mayRedirect(request)) return null
  const url = new URL(request.url)
  const rule = findRedirect(table, url.pathname)
  if (!rule) return null
  if (rule.type === 410) return { kind: 'gone' }
  if (!rule.to) return null
  try {
    return { kind: 'redirect', status: rule.type, location: redirectLocation(rule.to, url.search) }
  } catch {
    // A target that is no URL (a hand-edited database): the page as usual.
    return null
  }
}

/**
 * The redirect response. A permanent one may be kept by browsers and proxies
 * for an hour (not forever: an editor can change it); a temporary one is
 * asked again every time.
 */
export function redirectResponse(status: 301 | 302, location: string): Response {
  return new Response(null, {
    status,
    headers: { location, 'cache-control': status === 301 ? 'public, max-age=3600' : 'no-cache' },
  })
}

/** The request carries one of the site's cookies (`cms_*`: the session, preview...). */
const hasAppCookie = (request: Request | undefined) =>
  !!request?.headers
    .get('cookie')
    ?.split(';')
    .some((part) => part.trim().startsWith('cms_'))

/**
 * The rendered "gone" page as a 410 that search engines drop. Rendered for a
 * signed-in visitor (a `cms_*` cookie) or setting a cookie, it is personal:
 * `private, no-store`, never kept by a shared cache.
 */
export function goneResponse(page: Response, request?: Request): Response {
  const headers = new Headers(page.headers)
  headers.set('x-robots-tag', 'noindex')
  const personal = hasAppCookie(request) || page.headers.has('set-cookie')
  headers.set('cache-control', personal ? 'private, no-store' : 'no-cache')
  if (personal) headers.append('vary', 'Cookie')
  return new Response(page.body, { status: 410, statusText: 'Gone', headers })
}
