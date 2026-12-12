import { Registry } from 'prom-client'
import { describe, expect, it } from 'vitest'

import { createMetrics } from './metrics'

const ok = async () => new Response('page', { status: 200 })

describe('metrics', () => {
  it('counts requests by method and status, and serves them to a direct scrape', async () => {
    const handle = createMetrics(new Registry())
    await handle(new Request('http://pod:3000/articles'), ok)
    const res = await handle(new Request('http://pod:3000/metrics'), ok)
    const body = await res.text()
    expect(res.headers.get('content-type')).toMatch(/text\/plain/)
    expect(body).toContain('http_requests_total{method="GET",status="200"} 1')
    expect(body).toContain('http_request_duration_seconds_bucket')
  })

  it('hides /metrics from requests through the Gateway', async () => {
    const handle = createMetrics(new Registry())
    const res = await handle(new Request('https://cms.example.com/metrics', { headers: { 'x-forwarded-for': '203.0.113.7' } }), ok)
    expect(res.status).toBe(404)
    expect(await res.text()).not.toContain('http_requests_total')
  })

  it('counts a request that throws as a 500', async () => {
    const handle = createMetrics(new Registry())
    await expect(handle(new Request('http://pod:3000/x'), async () => { throw new Error('boom') })).rejects.toThrow('boom')
    const body = await (await handle(new Request('http://pod:3000/metrics'), ok)).text()
    expect(body).toContain('status="500"')
  })
})
