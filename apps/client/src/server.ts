import './instrument.server'

import handler from '@tanstack/react-start/server-entry'

import { caches } from '@/lib/cache/caches.server'
import { reportServerError } from '@/lib/error-tracking/server'
import { createMetrics } from '@/lib/metrics'
import { framePolicyFor } from '@/features/forms/embed'
import { frameAncestorsPolicy, withFrameAncestors } from '@/lib/preview/frame-ancestors'
import { goneResponse, mayRedirect, redirectOutcome, redirectResponse, withGoneHeader } from '@/lib/redirects/redirects'
import { loadRedirects } from '@/lib/redirects/redirects.server'

const metrics = createMetrics()
// Visitors' pages from memory, Cache-Control on every page (lib/cache/page-cache.ts).
const pages = caches().pages
// Only Strapi's admin may frame the pages (its preview pane).
const frameAncestors = frameAncestorsPolicy({
  STRAPI_PUBLIC_URL: process.env.STRAPI_PUBLIC_URL,
  VITE_STRAPI_URL: process.env.VITE_STRAPI_URL || import.meta.env.VITE_STRAPI_URL,
})

export default {
  /*
   * Every request is counted (/metrics, for Prometheus only). What escapes the
   * handler is reported, its event id logged, and rethrown for the runtime to
   * answer 500 as before.
   *
   * The redirects managed in Strapi come first (lib/redirects): a 301/302
   * before the page cache and the router; a gone path (410) renders the
   * "gone" page, never from or into the cache.
   */
  async fetch(req: Request): Promise<Response> {
    return metrics(req, async (incoming) => {
      try {
        const outcome = mayRedirect(incoming) ? redirectOutcome(await loadRedirects(), incoming) : null
        if (outcome?.kind === 'redirect') return redirectResponse(outcome.status, outcome.location)
        const request = withGoneHeader(incoming, outcome?.kind === 'gone')
        if (outcome?.kind === 'gone') return goneResponse(withFrameAncestors(await handler.fetch(request), frameAncestors))
        // A form's embed may be framed by any site (features/forms/embed.ts).
        return await pages.handle(request, async (req) => withFrameAncestors(await handler.fetch(req), framePolicyFor(new URL(req.url).pathname, frameAncestors)))
      } catch (error) {
        reportServerError(error, { mechanism: 'server-entry' }, 'request failed', { path: new URL(incoming.url).pathname })
        throw error
      }
    })
  },
}
