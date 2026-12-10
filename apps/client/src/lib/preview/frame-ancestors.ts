/*
 * Who may frame the site's pages: the Strapi admin only (its preview pane).
 * The admin is served from Strapi's public URL: STRAPI_PUBLIC_URL at runtime,
 * else VITE_STRAPI_URL (baked at build). Without either, only the site itself.
 */
export function frameAncestorsPolicy(env: { STRAPI_PUBLIC_URL?: string; VITE_STRAPI_URL?: string }) {
  for (const url of [env.STRAPI_PUBLIC_URL, env.VITE_STRAPI_URL]) {
    if (!url) continue
    try {
      const { origin, protocol } = new URL(url)
      if (protocol === 'http:' || protocol === 'https:') return `frame-ancestors ${origin}`
    } catch {
      // not an absolute URL: try the next one
    }
  }
  return "frame-ancestors 'self'"
}

/**
 * `response` with the frame-ancestors directive, on HTML documents (the
 * only responses a browser frames). An existing policy keeps its own.
 */
export function withFrameAncestors(response: Response, policy: string): Response {
  if (!response.headers.get('content-type')?.startsWith('text/html')) return response
  const existing = response.headers.get('content-security-policy')
  if (existing?.includes('frame-ancestors')) return response
  const value = existing ? `${existing}; ${policy}` : policy
  try {
    response.headers.set('content-security-policy', value)
    return response
  } catch {
    // Immutable headers (a fetch() response passed through): copy it.
    const copy = new Response(response.body, response)
    copy.headers.set('content-security-policy', value)
    return copy
  }
}
