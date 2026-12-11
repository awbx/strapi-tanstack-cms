import './instrument.server'

import handler from '@tanstack/react-start/server-entry'

import { caches } from '@/lib/cache/caches.server'
import { reportServerError } from '@/lib/error-tracking/server'
import { createMetrics } from '@/lib/metrics'
import { framePolicyFor } from '@/features/forms/embed'
import { frameAncestorsPolicy, withFrameAncestors } from '@/lib/preview/frame-ancestors'
import { goneResponse, mayRedirect, redirectOutcome, redirectResponse, withGoneHeader } from '@/lib/redirects/redirects'
import { loadRedirects } from '@/lib/redirects/redirects.server'
import { contentSecurityPolicy, createNonce, cspMode, withContentSecurityPolicy, withSecurityHeaders } from '@/lib/security/headers'

const metrics = createMetrics()
// Visitors' pages from memory, Cache-Control on every page (lib/cache/page-cache.ts).
const pages = caches().pages
// Only Strapi's admin may frame the pages (its preview pane).
const frameAncestors = frameAncestorsPolicy({
  STRAPI_PUBLIC_URL: process.env.STRAPI_PUBLIC_URL,
  VITE_STRAPI_URL: process.env.VITE_STRAPI_URL || import.meta.env.VITE_STRAPI_URL,
})
// The pages' Content-Security-Policy (lib/security/headers.ts); none from Vite's dev server.
const csp = import.meta.env.DEV ? 'off' : cspMode(process.env)
const cspEnv = { ...process.env, VITE_STRAPI_URL: process.env.VITE_STRAPI_URL || import.meta.env.VITE_STRAPI_URL }

/*
 * Renders a page with a fresh nonce: the router puts it on the scripts it
 * renders (src/router.tsx), the policy allows it. Inside the page cache, so
 * a cached page keeps the policy it was rendered with.
 */
async function render(request: Request): Promise<Response> {
  const nonce = createNonce()
  const response = await handler.fetch(request, { context: { nonce } })
  // A form's embed may be framed by any site (features/forms/embed.ts).
  const framing = framePolicyFor(new URL(request.url).pathname, frameAncestors)
  return withFrameAncestors(withContentSecurityPolicy(response, contentSecurityPolicy(nonce, cspEnv), csp), framing)
}

export default {
  /*
   * Every request is counted (/metrics, for Prometheus only). What escapes the
   * handler is reported, its event id logged, and rethrown for the runtime to
   * answer 500 as before.
   *
   * The redirects managed in Strapi come first (lib/redirects): a 301/302
   * before the page cache and the router; a gone path (410) renders the
   * "gone" page, never from or into the cache.
   *
   * Every response gets the security headers (lib/security/headers.ts).
   */
  async fetch(req: Request): Promise<Response> {
    return metrics(req, async (incoming) => {
      try {
        const outcome = mayRedirect(incoming) ? redirectOutcome(await loadRedirects(), incoming) : null
        if (outcome?.kind === 'redirect') return withSecurityHeaders(redirectResponse(outcome.status, outcome.location))
        const request = withGoneHeader(incoming, outcome?.kind === 'gone')
        if (outcome?.kind === 'gone') return withSecurityHeaders(goneResponse(await render(request), incoming))
        return withSecurityHeaders(await pages.handle(request, render))
      } catch (error) {
        reportServerError(error, { mechanism: 'server-entry' }, 'request failed', { path: new URL(incoming.url).pathname })
        throw error
      }
    })
  },
}
