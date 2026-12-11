/**
 * Production needs SITE_URL (security audit L5): without it, absolute URLs
 * (canonical, hreflang, sitemap, RSS, JSON-LD) come from the request's
 * X-Forwarded-Proto/Host, which a client can set, and those pages are cached
 * and served to everyone. The server entry calls this at start: a missing or
 * relative SITE_URL stops the process with this message instead.
 */
export function checkSiteUrl(env: Record<string, string | undefined>): void {
  if (env.NODE_ENV !== 'production') return
  const value = env.SITE_URL?.trim()
  if (!value) {
    throw new Error(`SITE_URL is required in production: the site's public origin, e.g. SITE_URL=https://example.com (README "Search engines").`)
  }
  let protocol = ''
  try {
    protocol = new URL(value).protocol
  } catch {
    // not a URL
  }
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error(`SITE_URL must be an absolute http(s) URL, e.g. https://example.com (got "${value}").`)
  }
}
