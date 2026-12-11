import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/session/session.server', () => ({ strapiInternalUrl: () => 'http://strapi.internal:1337/' }))

const { loadRedirects, purgeRedirects, resetRedirects } = await import('./redirects.server')

const rules = [
  { from: '/blog', to: '/articles', type: 301 },
  { from: '/gone', to: null, type: 410 },
]
const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }))

afterEach(() => {
  resetRedirects()
  vi.restoreAllMocks()
})

describe('loadRedirects', () => {
  it("reads Strapi's table route", async () => {
    const fetchImpl = answer({ data: rules })
    const table = await loadRedirects({ fetchImpl, now: 0 })
    expect(fetchImpl).toHaveBeenCalledWith('http://strapi.internal:1337/api/redirects/table', expect.objectContaining({ headers: { accept: 'application/json' } }))
    expect([...table.keys()]).toEqual(['/blog', '/gone'])
  })

  it('is cached for a minute, shared between concurrent requests', async () => {
    const fetchImpl = answer({ data: rules })
    await Promise.all([loadRedirects({ fetchImpl, now: 0 }), loadRedirects({ fetchImpl, now: 0 })])
    await loadRedirects({ fetchImpl, now: 59_000 })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await loadRedirects({ fetchImpl, now: 61_000 })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('is read again after a purge (POST /api/revalidate)', async () => {
    await loadRedirects({ fetchImpl: answer({ data: rules }), now: 0 })
    purgeRedirects()
    const table = await loadRedirects({ fetchImpl: answer({ data: [] }), now: 1000 })
    expect(table.size).toBe(0)
  })

  it('does not keep a table read before a purge', async () => {
    let release!: (response: Response) => void
    const slow = vi.fn(() => new Promise<Response>((resolve) => (release = resolve)))
    const stale = loadRedirects({ fetchImpl: slow, now: 0 })
    purgeRedirects()
    release(new Response(JSON.stringify({ data: rules })))
    await stale
    const fresh = await loadRedirects({ fetchImpl: answer({ data: [] }), now: 1 })
    expect(fresh.size).toBe(0)
  })

  it('keeps the last table when Strapi fails, and retries soon', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect((await loadRedirects({ fetchImpl: answer({ error: {} }, 500), now: 0 })).size).toBe(0)
    const good = await loadRedirects({ fetchImpl: answer({ data: rules }), now: 20_000 })
    expect(good.size).toBe(2)
    const down = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    expect(await loadRedirects({ fetchImpl: down, now: 200_000 })).toBe(good)
  })
})
