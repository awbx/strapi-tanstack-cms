import { describe, expect, it } from 'vitest'

import { imageVariantUrl, isConvertible, pictureSources, variantWidths, versionOf } from './sources'

describe('variantWidths', () => {
  it('offers each listed width below the original, then the original size', () => {
    expect(variantWidths(700)).toEqual([
      { request: 320, descriptor: 320 },
      { request: 480, descriptor: 480 },
      { request: 640, descriptor: 640 },
      { request: 768, descriptor: 700 },
    ])
  })

  it('stops at the largest listed width for a large original', () => {
    const widths = variantWidths(4000)
    expect(widths.at(-1)).toEqual({ request: 1920, descriptor: 1920 })
    expect(widths).toHaveLength(8)
  })

  it('keeps a small original at its size', () => {
    expect(variantWidths(120)).toEqual([{ request: 320, descriptor: 120 }])
    expect(variantWidths(320)).toEqual([{ request: 320, descriptor: 320 }])
  })

  it('caps at maxWidth (small slots)', () => {
    expect(variantWidths(3000, 480)).toEqual([
      { request: 320, descriptor: 320 },
      { request: 480, descriptor: 480 },
    ])
    expect(variantWidths(undefined, 320)).toEqual([{ request: 320, descriptor: 320 }])
  })
})

describe('isConvertible', () => {
  it('converts raster images, by MIME or else by extension', () => {
    expect(isConvertible({ url: '/uploads/a.jpg', mime: 'image/jpeg' })).toBe(true)
    expect(isConvertible({ url: '/uploads/a', mime: 'image/png' })).toBe(true)
    expect(isConvertible({ url: 'https://site/uploads/a.WEBP?x=1' })).toBe(true)
  })

  it('leaves SVG, GIF and video alone', () => {
    expect(isConvertible({ url: '/uploads/logo.svg', mime: 'image/svg+xml' })).toBe(false)
    expect(isConvertible({ url: '/uploads/anim.gif', mime: 'image/gif' })).toBe(false)
    expect(isConvertible({ url: '/uploads/clip.mp4', mime: 'video/mp4' })).toBe(false)
    expect(isConvertible({ url: '/uploads/logo.svg' })).toBe(false)
  })
})

describe('pictureSources', () => {
  it('lists AVIF then WebP, each a w-srcset from /api/image with the version', () => {
    const sources = pictureSources({
      url: '/uploads/cover_abc.jpg',
      width: 500,
      mime: 'image/jpeg',
      updatedAt: '2026-12-01T10:00:00.000Z',
    })
    const v = versionOf('2026-12-01T10:00:00.000Z')
    expect(sources).toEqual([
      {
        type: 'image/avif',
        srcSet: `/api/image?src=%2Fuploads%2Fcover_abc.jpg&w=320&f=avif&v=${v} 320w, /api/image?src=%2Fuploads%2Fcover_abc.jpg&w=480&f=avif&v=${v} 480w, /api/image?src=%2Fuploads%2Fcover_abc.jpg&w=640&f=avif&v=${v} 500w`,
      },
      {
        type: 'image/webp',
        srcSet: `/api/image?src=%2Fuploads%2Fcover_abc.jpg&w=320&f=webp&v=${v} 320w, /api/image?src=%2Fuploads%2Fcover_abc.jpg&w=480&f=webp&v=${v} 480w, /api/image?src=%2Fuploads%2Fcover_abc.jpg&w=640&f=webp&v=${v} 500w`,
      },
    ])
  })

  it('has none for an SVG', () => {
    expect(pictureSources({ url: '/uploads/logo.svg', mime: 'image/svg+xml', width: 200 })).toEqual([])
  })

  it('works without a version (no updatedAt)', () => {
    expect(imageVariantUrl('https://cdn.example/uploads/a.png', 320, 'webp')).toBe(
      '/api/image?src=https%3A%2F%2Fcdn.example%2Fuploads%2Fa.png&w=320&f=webp',
    )
    expect(versionOf('not a date')).toBeUndefined()
    expect(versionOf(null)).toBeUndefined()
  })
})
