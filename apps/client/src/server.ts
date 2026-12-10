import './instrument.server'

import handler from '@tanstack/react-start/server-entry'

import { caches } from '@/lib/cache/caches.server'
import { reportServerError } from '@/lib/error-tracking/server'
import { createMetrics } from '@/lib/metrics'
import { frameAncestorsPolicy, withFrameAncestors } from '@/lib/preview/frame-ancestors'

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
   */
  async fetch(req: Request): Promise<Response> {
    return metrics(req, async (request) => {
      try {
        return await pages.handle(request, async (req) => withFrameAncestors(await handler.fetch(req), frameAncestors))
      } catch (error) {
        reportServerError(error, { mechanism: 'server-entry' }, 'request failed', { path: new URL(request.url).pathname })
        throw error
      }
    })
  },
}
