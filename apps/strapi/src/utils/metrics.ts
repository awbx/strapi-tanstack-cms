import { Counter, Histogram, Registry, collectDefaultMetrics } from 'prom-client';

/**
 * Prometheus metrics for the platform's project dashboards: http_requests_total and
 * http_request_duration_seconds by method and status, plus Node's defaults.
 *
 * GET /metrics answers only requests that did not come through the Gateway:
 * Prometheus scrapes the pod directly, while everything from the public host
 * carries X-Forwarded-For.
 */
export interface MetricsContext {
  method: string;
  path: string;
  status: number;
  body?: unknown;
  type?: string;
  get(header: string): string;
}

export function createMetrics(registry = new Registry()) {
  collectDefaultMetrics({ register: registry });
  const labelNames = ['method', 'status'] as const;
  const requests = new Counter({
    name: 'http_requests_total',
    help: 'HTTP requests served',
    labelNames,
    registers: [registry],
  });
  const duration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'Time to serve an HTTP request',
    labelNames,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [registry],
  });

  return async function metrics(ctx: MetricsContext, next: () => Promise<unknown>) {
    if (ctx.path === '/metrics') {
      if (ctx.method !== 'GET' || ctx.get('x-forwarded-for')) {
        ctx.status = 404;
        return;
      }
      ctx.type = registry.contentType;
      ctx.body = await registry.metrics();
      return;
    }
    const end = duration.startTimer();
    try {
      await next();
    } finally {
      // Outermost middleware: strapi::errors has already turned a thrown error
      // into its status.
      const labels = { method: ctx.method, status: String(ctx.status) };
      end(labels);
      requests.inc(labels);
    }
  };
}
