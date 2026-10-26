import { Counter, Histogram, Registry, collectDefaultMetrics } from 'prom-client'

/**
 * Prometheus metrics of the SSR server for the platform's project dashboards:
 * http_requests_total and http_request_duration_seconds by method and status.
 *
 * GET /metrics answers only requests that did not come through the Gateway:
 * Prometheus scrapes the pod directly; everything from the public host
 * carries X-Forwarded-For.
 */
export function createMetrics(registry = new Registry()) {
  collectDefaultMetrics({ register: registry })
  const labelNames = ['method', 'status'] as const
  const requests = new Counter({ name: 'http_requests_total', help: 'HTTP requests served', labelNames, registers: [registry] })
  const duration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'Time to serve an HTTP request',
    labelNames,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [registry],
  })

  return async function handle(req: Request, next: (req: Request) => Promise<Response>): Promise<Response> {
    if (new URL(req.url).pathname === '/metrics') {
      if (req.method !== 'GET' || req.headers.has('x-forwarded-for')) {
        return new Response('Not Found', { status: 404 })
      }
      return new Response(await registry.metrics(), { headers: { 'content-type': registry.contentType } })
    }
    const end = duration.startTimer()
    let status = 500
    try {
      const res = await next(req)
      status = res.status
      return res
    } finally {
      const labels = { method: req.method, status: String(status) }
      end(labels)
      requests.inc(labels)
    }
  }
}
