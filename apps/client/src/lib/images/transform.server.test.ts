import sharp from 'sharp'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import {
  createImageHandler,
  limiter,
  parseImageRequest,
  QueueFullError,
  resolveImageSource,
  type ImageSourceSettings,
} from './transform.server'
import { memoryVariantCache } from './variant-cache.server'

const local: ImageSourceSettings = {
  strapiPublicUrl: 'http://localhost/strapi',
  strapiInternalUrl: 'http://strapi:1337',
}
const separateHosts: ImageSourceSettings = {
  strapiPublicUrl: 'https://cms-strapi.example.com',
  strapiInternalUrl: 'http://strapi:1337',
  siteUrl: 'https://cms.example.com/',
  extraSources: ['https://cdn.example.net/media/'],
}

describe('parseImageRequest', () => {
  const parse = (query: string) => parseImageRequest(new URL(`http://site/api/image?${query}`))

  it('takes a source, a listed width, a format and a version', () => {
    expect(parse('src=%2Fuploads%2Fa.jpg&w=640&f=avif&v=mi4x2k')).toEqual({
      src: '/uploads/a.jpg',
      width: 640,
      format: 'avif',
      version: 'mi4x2k',
    })
  })

  it('refuses a source with a query or a fragment (one file, one cache key)', () => {
    expect(parse('src=%2Fuploads%2Fa.jpg%3Fx%3D1&w=640&f=avif')).toBeNull()
    expect(parse('src=%2Fuploads%2Fa.jpg%23x&w=640&f=avif')).toBeNull()
    expect(parse('src=https%3A%2F%2Fcms.example.com%2Fuploads%2Fa.jpg%3F&w=640&f=avif')).toBeNull()
  })

  it('refuses unlisted widths and formats, and odd versions', () => {
    expect(parse('src=%2Fuploads%2Fa.jpg&w=641&f=avif')).toBeNull()
    expect(parse('src=%2Fuploads%2Fa.jpg&w=640&f=png')).toBeNull()
    expect(parse('src=%2Fuploads%2Fa.jpg&w=640&f=webp&v=..%2F')).toBeNull()
    expect(parse('w=640&f=webp')).toBeNull()
  })
})

describe('resolveImageSource (only our uploads)', () => {
  it("reads Strapi's /uploads/ paths from Strapi on the internal network", () => {
    expect(resolveImageSource('/uploads/a.jpg', local)).toEqual({
      fetchUrl: 'http://strapi:1337/uploads/a.jpg',
      publicUrl: 'http://localhost/strapi/uploads/a.jpg',
    })
  })

  it("reads absolute URLs under Strapi's public uploads internally", () => {
    expect(resolveImageSource('https://cms-strapi.example.com/uploads/a.jpg', separateHosts)).toEqual({
      fetchUrl: 'http://strapi:1337/uploads/a.jpg',
      publicUrl: 'https://cms-strapi.example.com/uploads/a.jpg',
    })
  })

  it("reads the site's /uploads/ (a bucket behind the site's host) and IMAGE_SOURCES prefixes as they are", () => {
    expect(resolveImageSource('https://cms.example.com/uploads/b.png', separateHosts)?.fetchUrl).toBe('https://cms.example.com/uploads/b.png')
    expect(resolveImageSource('https://cdn.example.net/media/c.png', separateHosts)?.fetchUrl).toBe('https://cdn.example.net/media/c.png')
  })

  it('refuses anything else', () => {
    for (const src of [
      '/admin/secret.png',
      '/uploads/../admin/x.png',
      '/uploads/%2e%2e/admin/x.png',
      '//evil.example/uploads/a.jpg',
      'https://evil.example/uploads/a.jpg',
      'https://cms.example.com/api/users',
      'https://cms.example.com.evil.example/uploads/a.jpg',
      'https://user:pass@cms.example.com/uploads/a.jpg',
      'https://cdn.example.net/other/c.png',
      'file:///etc/passwd',
      'data:image/png;base64,AAAA',
    ]) {
      expect(resolveImageSource(src, separateHosts), src).toBeNull()
    }
  })
})

describe('limiter', () => {
  it('runs at most `limit` tasks at a time', async () => {
    const run = limiter(2)
    let active = 0
    let peak = 0
    const task = () =>
      run(async () => {
        active++
        peak = Math.max(peak, active)
        await new Promise((resolve) => setTimeout(resolve, 5))
        active--
      })
    await Promise.all([task(), task(), task(), task(), task()])
    expect(peak).toBe(2)
  })
})

describe('limiter queue', () => {
  it('refuses a task when `maxWaiting` tasks already wait', async () => {
    const run = limiter(1, 2)
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const results = [1, 2, 3, 4, 5].map((n) => run(async () => (await gate, n)))
    const settled = Promise.allSettled(results)
    release()
    const outcome = await settled
    expect(outcome.filter((r) => r.status === 'fulfilled')).toHaveLength(3)
    const rejected = outcome.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    expect(rejected).toHaveLength(2)
    expect(rejected[0]!.reason).toBeInstanceOf(QueueFullError)
  })
})

describe('GET /api/image', () => {
  let jpeg: Uint8Array
  beforeAll(async () => {
    jpeg = new Uint8Array(
      await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: 200, g: 80, b: 40 } } })
        .jpeg()
        .toBuffer(),
    )
  })

  const request = (query: string, headers: Record<string, string> = {}) =>
    new Request(`http://site/api/image?${query}`, { headers })

  it('converts an upload to AVIF/WebP at the width asked, cached for a year when versioned', async () => {
    const fetchOriginal = vi.fn(async () => jpeg)
    const handle = createImageHandler({ settings: local, cache: memoryVariantCache(), fetchOriginal, log: () => undefined })

    const avif = await handle(request('src=%2Fuploads%2Fa.jpg&w=640&f=avif&v=abc'))
    expect(avif.status).toBe(200)
    expect(avif.headers.get('content-type')).toBe('image/avif')
    expect(avif.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    const avifBytes = new Uint8Array(await avif.arrayBuffer())
    const avifMeta = await sharp(avifBytes).metadata()
    expect(avifMeta.width).toBe(640)
    expect(avifMeta.height).toBe(427)
    expect(avifBytes.byteLength).toBeLessThan(jpeg.byteLength)
    expect(fetchOriginal).toHaveBeenCalledWith('http://strapi:1337/uploads/a.jpg')

    const webp = await handle(request('src=%2Fuploads%2Fa.jpg&w=1920&f=webp'))
    expect(webp.headers.get('content-type')).toBe('image/webp')
    expect(webp.headers.get('cache-control')).toBe('public, max-age=86400')
    // Never enlarged.
    expect((await sharp(new Uint8Array(await webp.arrayBuffer())).metadata()).width).toBe(1200)
  })

  it('converts once: later and concurrent requests come from the cache', async () => {
    const fetchOriginal = vi.fn(async () => jpeg)
    const handle = createImageHandler({ settings: local, cache: memoryVariantCache(), fetchOriginal, log: () => undefined })
    const query = 'src=%2Fuploads%2Fa.jpg&w=320&f=webp&v=abc'
    const [a, b] = await Promise.all([handle(request(query)), handle(request(query))])
    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    // The cache write follows the conversion.
    await new Promise((resolve) => setTimeout(resolve, 0))
    const c = await handle(request(query))
    expect(c.status).toBe(200)
    expect(fetchOriginal).toHaveBeenCalledTimes(1)

    const etag = c.headers.get('etag')!
    const notModified = await handle(request(query, { 'if-none-match': etag }))
    expect(notModified.status).toBe(304)
  })

  it('redirects to the original when it cannot be read or converted (an existing upload still shows)', async () => {
    const log = vi.fn()
    const broken = createImageHandler({
      settings: local,
      cache: memoryVariantCache(),
      fetchOriginal: async () => new TextEncoder().encode('not an image'),
      log,
    })
    const response = await broken(request('src=%2Fuploads%2Fa.jpg&w=640&f=avif'))
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('http://localhost/strapi/uploads/a.jpg')
    expect(log).toHaveBeenCalled()

    const down = createImageHandler({
      settings: local,
      cache: memoryVariantCache(),
      fetchOriginal: async () => {
        throw new Error('original: HTTP 404')
      },
      log: () => undefined,
    })
    expect((await down(request('src=%2Fuploads%2Fgone.jpg&w=640&f=webp'))).status).toBe(302)
  })

  it('refuses other sources and bad parameters (400), other methods (405)', async () => {
    const fetchOriginal = vi.fn(async () => jpeg)
    const handle = createImageHandler({ settings: local, cache: memoryVariantCache(), fetchOriginal })
    expect((await handle(request('src=https%3A%2F%2Fevil.example%2Fa.jpg&w=640&f=webp'))).status).toBe(400)
    expect((await handle(request('src=%2Fuploads%2Fa.jpg&w=999&f=webp'))).status).toBe(400)
    expect((await handle(new Request('http://site/api/image?src=%2Fuploads%2Fa.jpg&w=640&f=webp', { method: 'POST' }))).status).toBe(405)
    expect(fetchOriginal).not.toHaveBeenCalled()
  })
  describe('cache flooding and queueing', () => {
    const quiet = () => undefined
    const t0 = Date.parse('2026-12-01T10:00:00Z')

    it('100 distinct versions of one variant cost one conversion', async () => {
      let now = t0
      const encode = vi.fn(async () => new Uint8Array([1, 2, 3]))
      const handle = createImageHandler({ settings: local, cache: memoryVariantCache(), fetchOriginal: async () => jpeg, encode, log: quiet, now: () => now })
      for (let i = 0; i < 100; i++) {
        now = t0 + i * 100
        // Past, recent and far-future versions alike.
        const v = (i % 3 === 0 ? t0 - i * 1000 : i % 3 === 1 ? now : t0 + 10 ** 12 + i).toString(36)
        const response = await handle(request(`src=%2Fuploads%2Fa.jpg&w=640&f=webp&v=${v}`))
        expect(response.status).toBe(200)
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      expect(encode).toHaveBeenCalledTimes(1)
    })

    it('100 query or encoding variants of one source cost at most one conversion', async () => {
      const encode = vi.fn(async () => new Uint8Array([1, 2, 3]))
      const handle = createImageHandler({ settings: separateHosts, cache: memoryVariantCache(), fetchOriginal: async () => jpeg, encode, log: quiet })
      const statuses = new Set<number>()
      for (let i = 0; i < 100; i++) {
        const variants = [
          `src=${encodeURIComponent(`/uploads/a.jpg?x=${i}`)}&w=640&f=webp`,
          `src=${encodeURIComponent(`https://cms.example.com/uploads/a.jpg#${i}`)}&w=640&f=webp`,
          `src=%2Fuploads%2Fa.jpg&w=640&f=webp&x=${i}`,
          `src=${encodeURIComponent(i % 2 ? '/uploads/%61.jpg' : '/uploads/./a.jpg')}&w=640&f=webp&cb=${i}`,
        ]
        for (const query of variants) statuses.add((await handle(request(query))).status)
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      expect([...statuses].sort()).toEqual([200, 400])
      expect(encode).toHaveBeenCalledTimes(1)
    })

    it('makes the variant again once the file was replaced (a newer version), not before', async () => {
      let now = t0
      let colour = 1
      const encode = vi.fn(async () => new Uint8Array([colour]))
      const handle = createImageHandler({ settings: local, cache: memoryVariantCache(), fetchOriginal: async () => jpeg, encode, log: quiet, now: () => now })
      const get = async (v: number) => {
        const response = await handle(request(`src=%2Fuploads%2Fa.jpg&w=640&f=webp&v=${v.toString(36)}`))
        await new Promise((resolve) => setTimeout(resolve, 0))
        return response
      }
      expect(new Uint8Array(await (await get(t0 - 5000)).arrayBuffer())).toEqual(new Uint8Array([1]))
      // Replaced an hour later: the new version is newer than the variant.
      now = t0 + 3_600_000
      colour = 2
      const fresh = await get(now - 1000)
      expect(new Uint8Array(await fresh.arrayBuffer())).toEqual(new Uint8Array([2]))
      expect(fresh.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
      expect(encode).toHaveBeenCalledTimes(2)

      // A version newer than a variant made seconds ago: the stale bytes, not cached for long.
      now += 10_000
      const soon = await get(now)
      expect(soon.status).toBe(200)
      expect(soon.headers.get('cache-control')).toBe('public, max-age=60')
      expect(encode).toHaveBeenCalledTimes(2)
    })

    it('sends the original (302) instead of queueing past the limit', async () => {
      let release!: () => void
      const gate = new Promise<void>((resolve) => (release = resolve))
      const encode = vi.fn(async () => {
        await gate
        return new Uint8Array([1])
      })
      const handle = createImageHandler({
        settings: local,
        cache: memoryVariantCache(),
        fetchOriginal: async () => jpeg,
        encode,
        log: quiet,
        concurrency: 1,
        maxQueue: 2,
      })
      const widths = [320, 480, 640, 768, 1024, 1280]
      const pending = widths.map((w) => handle(request(`src=%2Fuploads%2Fa.jpg&w=${w}&f=webp`)))
      await new Promise((resolve) => setTimeout(resolve, 10))
      release()
      const responses = await Promise.all(pending)
      const statuses = responses.map((r) => r.status)
      expect(statuses.filter((s) => s === 200)).toHaveLength(3)
      const redirected = responses.filter((r) => r.status === 302)
      expect(redirected).toHaveLength(3)
      expect(redirected[0]!.headers.get('location')).toBe('http://localhost/strapi/uploads/a.jpg')
      expect(redirected[0]!.headers.get('cache-control')).toBe('no-store')
      expect(encode).toHaveBeenCalledTimes(3)
    })
  })
})
