import { strapiPublicUrl } from '@/lib/strapi-url'

/** The media fields the URL helpers read (any populate of an upload file has them). */
type StrapiMedia = {
  url: string
  width?: number | null
  formats?: Partial<Record<string, { url: string; width: number }>> | null
}

/**
 * Determines if a URL is external (absolute) or internal (relative)
 */
export function isExternalUrl(url: string): boolean {
  if (!url) return false
  return url.startsWith('http://') || url.startsWith('https://') || url.startsWith('//')
}

/**
 * Normalizes Strapi URLs to include base URL if needed
 * For internal Strapi paths, prepends the Strapi base URL
 * For external URLs, returns as-is
 */
export function normalizeStrapiUrl(url: string): string {
  if (!url) return ''
  if (isExternalUrl(url)) return url

  const baseUrl = strapiPublicUrl()
  // Remove trailing slash from base URL and leading slash from url to avoid double slashes
  const normalizedBase = baseUrl.replace(/\/$/, '')
  const normalizedPath = url.startsWith('/') ? url : `/${url}`

  return `${normalizedBase}${normalizedPath}`
}

/**
 * Gets responsive image URL from Strapi media object
 * Falls back to original URL if format doesn't exist
 */
export function getResponsiveImageUrl(
  media: StrapiMedia,
  format: 'thumbnail' | 'small' | 'medium' | 'large' = 'large'
): string {
  if (!media) return ''

  // Try to get the requested format
  const formatUrl = media.formats?.[format]?.url

  // Fall back to original URL if format doesn't exist
  const url = formatUrl ?? media.url

  return normalizeStrapiUrl(url)
}

/**
 * Gets srcset string for responsive images from Strapi media
 * Includes all available formats with their widths
 */
export function getImageSrcSet(media: StrapiMedia): string {
  if (!media || !media.formats) return ''

  const srcsetParts: string[] = []

  // Add all available formats
  if (media.formats.thumbnail) {
    srcsetParts.push(`${normalizeStrapiUrl(media.formats.thumbnail.url)} ${media.formats.thumbnail.width}w`)
  }
  if (media.formats.small) {
    srcsetParts.push(`${normalizeStrapiUrl(media.formats.small.url)} ${media.formats.small.width}w`)
  }
  if (media.formats.medium) {
    srcsetParts.push(`${normalizeStrapiUrl(media.formats.medium.url)} ${media.formats.medium.width}w`)
  }
  if (media.formats.large) {
    srcsetParts.push(`${normalizeStrapiUrl(media.formats.large.url)} ${media.formats.large.width}w`)
  }

  // Add original if no formats exist or as fallback
  if (srcsetParts.length === 0 && media.width) {
    srcsetParts.push(`${normalizeStrapiUrl(media.url)} ${media.width}w`)
  }

  return srcsetParts.join(', ')
}
