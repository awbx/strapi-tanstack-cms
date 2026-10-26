import './instrument.server'

import handler from '@tanstack/react-start/server-entry'

import { reportServerError } from '@/lib/error-tracking/server'
import { createMetrics } from '@/lib/metrics'

const metrics = createMetrics()

export default {
  /*
   * Every request is counted (/metrics, for Prometheus only). What escapes the
   * handler is reported, its event id logged, and rethrown for the runtime to
   * answer 500 as before.
   */
  async fetch(req: Request): Promise<Response> {
    return metrics(req, async (request) => {
      try {
        return await handler.fetch(request)
      } catch (error) {
        reportServerError(error, { mechanism: 'server-entry' }, 'request failed', { path: new URL(request.url).pathname })
        throw error
      }
    })
  },
}
