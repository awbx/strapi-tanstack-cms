/**
 * The page URL analytics gets (security audit L2): the path, and of the query
 * only the campaign parameters (`utm_*`). Search terms, tokens and anything
 * else a URL carries stay out. Auth and newsletter pages (reset codes, magic
 * link and newsletter tokens) lose their whole query.
 */
const NO_QUERY = /^(\/[^/]+)?\/(auth|newsletter)(\/|$)/

export function analyticsPageUrl(href: string, origin: string): string {
  const url = new URL(href, origin)
  const kept = new URLSearchParams()
  if (!NO_QUERY.test(url.pathname)) {
    for (const [name, value] of url.searchParams) if (name.startsWith('utm_')) kept.append(name, value)
  }
  const query = kept.toString()
  return `${url.origin}${url.pathname}${query ? `?${query}` : ''}`
}
