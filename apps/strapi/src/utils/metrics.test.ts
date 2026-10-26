import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { Registry } from 'prom-client';

import { createMetrics, type MetricsContext } from './metrics.ts';

function ctx(path: string, headers: Record<string, string> = {}, method = 'GET'): MetricsContext {
  return { method, path, status: 404, get: (h) => headers[h.toLowerCase()] ?? '' };
}

describe('metrics middleware', () => {
  it('counts requests by method and status, and serves them to a direct scrape', async () => {
    const metrics = createMetrics(new Registry());
    const page = ctx('/api/pages');
    await metrics(page, async () => {
      page.status = 200;
    });
    const scrape = ctx('/metrics');
    await metrics(scrape, async () => {});
    assert.match(String(scrape.type), /text\/plain/);
    assert.match(String(scrape.body), /http_requests_total\{method="GET",status="200"\} 1/);
    assert.match(String(scrape.body), /http_request_duration_seconds_bucket/);
  });

  it('hides /metrics from requests through the Gateway', async () => {
    const metrics = createMetrics(new Registry());
    const viaGateway = ctx('/metrics', { 'x-forwarded-for': '203.0.113.7' });
    await metrics(viaGateway, async () => {});
    assert.equal(viaGateway.status, 404);
    assert.equal(viaGateway.body, undefined);
  });

  it('records the status of a failed request', async () => {
    const metrics = createMetrics(new Registry());
    const failing = ctx('/api/x');
    await assert.rejects(
      metrics(failing, async () => {
        failing.status = 500;
        throw new Error('boom');
      }),
      /boom/,
    );
    const scrape = ctx('/metrics');
    await metrics(scrape, async () => {});
    assert.match(String(scrape.body), /status="500"/);
  });
});
