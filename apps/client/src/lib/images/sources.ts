/**
 * Modern formats for uploaded images (README "Images").
 *
 * Strapi keeps an upload in its own format (JPEG, PNG) and, with "responsive
 * friendly upload" on, three smaller copies of it (`formats`: small, medium,
 * large). It does not write WebP or AVIF. The site's own image endpoint,
 * `/api/image` (lib/images/transform.server.ts), makes them on request from
 * the original upload, at a width from `IMAGE_WIDTHS`, and caches them.
 *
 * `<Image>` renders a `<picture>`: an AVIF and a WebP `<source>` from that
 * endpoint, then the `<img>` with Strapi's own files as before, which every
 * browser can show (and which is what a file without any variant still shows).
 *
 * Shared by the server (the endpoint validates against the same lists) and
 * the browser: no Node imports here.
 */

/** The widths the endpoint makes, in pixels. Anything else is refused (no cache flooding). */
export const IMAGE_WIDTHS = [320, 480, 640, 768, 1024, 1280, 1600, 1920] as const
export type ImageWidth = (typeof IMAGE_WIDTHS)[number]

/** The formats the endpoint writes, best first (the browser takes the first `<source>` it supports). */
export const IMAGE_FORMATS = ['avif', 'webp'] as const
export type ImageFormat = (typeof IMAGE_FORMATS)[number]

export const IMAGE_MIME: Record<ImageFormat, string> = { avif: 'image/avif', webp: 'image/webp' }

export const IMAGE_ENDPOINT = '/api/image'

/*
 * What the endpoint converts. Not SVG (a vector: no gain, and its scripts
 * must not be rasterised by us), not GIF (often animated).
 */
const CONVERTIBLE_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/avif', 'image/tiff'])
const CONVERTIBLE_EXT = /\.(jpe?g|png|webp|avif|tiff?)$/i

/** The media fields the picture needs (any populate of an upload file returns them). */
export interface OptimizableMedia {
  url: string
  width?: number | null
  height?: number | null
  mime?: string | null
  /** Changes when the file is replaced in the Media Library (same URL): the variants' version. */
  updatedAt?: string | null
}

/** Whether the endpoint can make AVIF/WebP of this media (a raster image we know how to read). */
export function isConvertible(media: Pick<OptimizableMedia, 'url' | 'mime'>): boolean {
  if (!media.url) return false
  if (media.mime) return CONVERTIBLE_MIME.has(media.mime.toLowerCase())
  // No MIME (search hits, rich text): by the file name.
  return CONVERTIBLE_EXT.test(media.url.split(/[?#]/)[0] ?? '')
}

/** A short version token for a file's `updatedAt` (the variants of a replaced file get a new URL). */
export function versionOf(updatedAt: string | null | undefined): string | undefined {
  if (!updatedAt) return undefined
  const time = Date.parse(updatedAt)
  return Number.isNaN(time) ? undefined : time.toString(36)
}

/** The endpoint URL of one variant: same-origin, relative. */
export function imageVariantUrl(src: string, width: ImageWidth, format: ImageFormat, version?: string): string {
  const params = new URLSearchParams({ src, w: String(width), f: format })
  if (version) params.set('v', version)
  return `${IMAGE_ENDPOINT}?${params.toString()}`
}

/**
 * The widths to offer for an image `originalWidth` pixels wide: each allowed
 * width below it, then one that is not below it, described with the
 * original's width (the endpoint never enlarges, so that variant is the
 * original size). `maxWidth` caps the list (small slots: logos, thumbnails).
 * Without a known width, every allowed width up to `maxWidth`.
 */
export function variantWidths(
  originalWidth: number | null | undefined,
  maxWidth: number = IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1],
): { request: ImageWidth; descriptor: number }[] {
  const known = typeof originalWidth === 'number' && originalWidth > 0 ? originalWidth : undefined
  const limit = Math.min(known ?? Infinity, maxWidth)
  const out: { request: ImageWidth; descriptor: number }[] = []
  for (const width of IMAGE_WIDTHS) {
    if (width < limit) {
      out.push({ request: width, descriptor: width })
      continue
    }
    // The first allowed width at or over the limit, then stop.
    out.push({ request: width, descriptor: known !== undefined && known <= width ? known : width })
    break
  }
  // The same descriptor twice is invalid in a srcset (a tiny original): keep the first.
  return out.filter((entry, index) => out.findIndex((other) => other.descriptor === entry.descriptor) === index)
}

export interface PictureSource {
  type: string
  srcSet: string
}

/**
 * The `<source>`s of a media's `<picture>`: AVIF then WebP, each a `w`
 * srcset over `variantWidths`. None for what the endpoint does not convert
 * (SVG, GIF, video): the `<img>` alone then.
 */
export function pictureSources(media: OptimizableMedia, options: { maxWidth?: number } = {}): PictureSource[] {
  if (!isConvertible(media)) return []
  const widths = variantWidths(media.width, options.maxWidth)
  const version = versionOf(media.updatedAt)
  return IMAGE_FORMATS.map((format) => ({
    type: IMAGE_MIME[format],
    srcSet: widths.map(({ request, descriptor }) => `${imageVariantUrl(media.url, request, format, version)} ${descriptor}w`).join(', '),
  }))
}
