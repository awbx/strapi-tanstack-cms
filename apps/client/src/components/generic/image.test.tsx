// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { CoverImage } from '@/components/content/cover-image'

import { Image, type ImageMedia } from './image'

afterEach(cleanup)

const photo: ImageMedia = {
  url: '/uploads/cover_abc.jpg',
  alternativeText: 'Solar panels',
  width: 1600,
  height: 900,
  mime: 'image/jpeg',
  updatedAt: '2026-12-01T10:00:00.000Z',
  formats: {
    small: { url: '/uploads/small_cover_abc.jpg', width: 500 },
    large: { url: '/uploads/large_cover_abc.jpg', width: 1000 },
  },
  focalPoint: { x: 20, y: 80 },
}

describe('<Image>', () => {
  it('renders a picture: AVIF and WebP sources, then Strapi’s file with its size', () => {
    const { container } = render(<Image media={photo} sizes="(min-width: 1024px) 50vw, 100vw" />)
    const sources = [...container.querySelectorAll('picture > source')]
    expect(sources.map((s) => s.getAttribute('type'))).toEqual(['image/avif', 'image/webp'])
    for (const source of sources) {
      expect(source.getAttribute('sizes')).toBe('(min-width: 1024px) 50vw, 100vw')
      expect(source.getAttribute('srcset')).toMatch(/^\/api\/image\?src=%2Fuploads%2Fcover_abc\.jpg&w=320&f=(avif|webp)&v=\w+ 320w, /)
      expect(source.getAttribute('srcset')).toMatch(/w=1600&f=\w+&v=\w+ 1600w$/)
    }
    const img = container.querySelector('picture > img')!
    expect(img.getAttribute('src')).toMatch(/\/uploads\/large_cover_abc\.jpg$/)
    expect(img.getAttribute('srcset')).toContain('small_cover_abc.jpg 500w')
    expect(img.getAttribute('width')).toBe('1600')
    expect(img.getAttribute('height')).toBe('900')
    expect(img.getAttribute('alt')).toBe('Solar panels')
  })

  it('is lazy by default; a priority image is eager with a high fetch priority', () => {
    const { container, rerender } = render(<Image media={photo} />)
    let img = container.querySelector('img')!
    expect(img.getAttribute('loading')).toBe('lazy')
    expect(img.getAttribute('fetchpriority')).toBeNull()
    rerender(<Image media={photo} priority />)
    img = container.querySelector('img')!
    expect(img.getAttribute('loading')).toBe('eager')
    expect(img.getAttribute('fetchpriority')).toBe('high')
  })

  it('keeps the focal point in view when cropped (cover), not when contained', () => {
    const { container, rerender } = render(<Image media={photo} objectFit="cover" />)
    expect(container.querySelector('img')!.style.objectPosition).toBe('20% 80%')
    rerender(<Image media={photo} objectFit="contain" />)
    expect(container.querySelector('img')!.style.objectPosition).toBe('')
    rerender(<Image media={{ ...photo, focalPoint: null }} objectFit="cover" />)
    expect(container.querySelector('img')!.style.objectPosition).toBe('')
  })

  it('renders a plain img for an SVG, and an older upload without copies or MIME', () => {
    const svg = render(<Image media={{ url: '/uploads/logo.svg', mime: 'image/svg+xml' }} />).container
    expect(svg.querySelector('picture')).toBeNull()
    expect(svg.querySelector('img')!.getAttribute('src')).toMatch(/\/uploads\/logo\.svg$/)
    cleanup()

    // An upload from before variants existed: no formats, no updatedAt.
    const old = render(<Image media={{ url: '/uploads/old.png', width: 800, height: 600 }} />).container
    expect(old.querySelector('img')!.getAttribute('src')).toMatch(/\/uploads\/old\.png$/)
    expect(old.querySelectorAll('source')).toHaveLength(2)
    expect(old.querySelector('source')!.getAttribute('srcset')).not.toContain('&v=')
  })
})

describe('<CoverImage>', () => {
  it('crops around the focal point and is the LCP image when eager', () => {
    const { container } = render(<CoverImage image={photo} title="Solar" eager sizes="100vw" className="aspect-[4/3]" />)
    const img = container.querySelector('picture > img')!
    expect(img.getAttribute('fetchpriority')).toBe('high')
    expect(img.getAttribute('loading')).toBe('eager')
    expect(img.className).toContain('object-cover')
    expect((img as HTMLImageElement).style.objectPosition).toBe('20% 80%')
  })
})
