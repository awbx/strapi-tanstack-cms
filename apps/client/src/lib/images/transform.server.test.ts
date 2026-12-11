import sharp from 'sharp'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { createImageHandler, limiter, parseImageRequest, resolveImageSource, type ImageSourceSettings } from './transform.server'
import { memoryVariantCache } from './variant-cache.server'

const local: ImageSourceSettings = {
  strapiPublicUrl: 'http://localhost/strapi',
  strapiInternalUrl: 'http://strapi:1337',
}
const axis: ImageSourceSettings = {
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
    expect(resolveImageSource('https://cms-strapi.example.com/uploads/a.jpg', axis)).toEqual({
      fetchUrl: 'http://strapi:1337/uploads/a.jpg',
      publicUrl: 'https://cms-strapi.example.com/uploads/a.jpg',
    })
  })

  it("reads the site's /uploads/ (the bucket on the platform) and IMAGE_SOURCES prefixes as they are", () => {
    expect(resolveImageSource('https://cms.example.com/uploads/b.png', axis)?.fetchUrl).toBe('https://cms.example.com/uploads/b.png')
    expect(resolveImageSource('https://cdn.example.net/media/c.png', axis)?.fetchUrl).toBe('https://cdn.example.net/media/c.png')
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
      expect(resolveImageSource(src, axis), src).toBeNull()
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
})
