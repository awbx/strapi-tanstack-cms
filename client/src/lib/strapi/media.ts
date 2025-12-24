/**
 * Media utilities for working with Strapi media assets
 */

import type { StrapiMedia } from './generated/types'

const STRAPI_URL = import.meta.env.VITE_STRAPI_URL ?? 'http://localhost:1337'

/**
 * Build full URL for a Strapi media asset
 *
 * @param media - Strapi media object or URL string
 * @returns Full URL to the media asset
 */
export function buildImageUrl(media: StrapiMedia | string | null | undefined): string {
  if (!media) return ''

  const url = typeof media === 'string' ? media : media.url

  // Handle absolute URLs (external images)
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url
  }

  // Build full URL for Strapi uploads
  return `${STRAPI_URL}${url}`
}

/**
 * Get image props for use with <img> tag
 *
 * @param media - Strapi media object
 * @returns Props object with src, alt, width, height
 */
export function getImageProps(media: StrapiMedia | null | undefined) {
  if (!media) {
    return {
      src: '',
      alt: '',
      width: undefined,
      height: undefined,
    }
  }

  return {
    src: buildImageUrl(media),
    alt: media.alternativeText ?? media.caption ?? '',
    width: media.width ?? undefined,
    height: media.height ?? undefined,
  }
}

/**
 * Get responsive image sources from Strapi media formats
 *
 * @param media - Strapi media object
 * @returns Object with different size URLs
 */
export function getResponsiveImageSources(media: StrapiMedia | null | undefined) {
  if (!media || !media.formats) {
    return {
      thumbnail: buildImageUrl(media),
      small: buildImageUrl(media),
      medium: buildImageUrl(media),
      large: buildImageUrl(media),
      original: buildImageUrl(media),
    }
  }

  return {
    thumbnail: media.formats.thumbnail ? buildImageUrl(media.formats.thumbnail.url) : buildImageUrl(media),
    small: media.formats.small ? buildImageUrl(media.formats.small.url) : buildImageUrl(media),
    medium: media.formats.medium ? buildImageUrl(media.formats.medium.url) : buildImageUrl(media),
    large: media.formats.large ? buildImageUrl(media.formats.large.url) : buildImageUrl(media),
    original: buildImageUrl(media),
  }
}

/**
 * Get srcset attribute value for responsive images
 *
 * @param media - Strapi media object
 * @returns srcset string for use with <img srcset="">
 */
export function getImageSrcSet(media: StrapiMedia | null | undefined): string {
  if (!media || !media.formats) return ''

  const sources: string[] = []

  if (media.formats.thumbnail) {
    sources.push(`${buildImageUrl(media.formats.thumbnail.url)} ${media.formats.thumbnail.width}w`)
  }
  if (media.formats.small) {
    sources.push(`${buildImageUrl(media.formats.small.url)} ${media.formats.small.width}w`)
  }
  if (media.formats.medium) {
    sources.push(`${buildImageUrl(media.formats.medium.url)} ${media.formats.medium.width}w`)
  }
  if (media.formats.large) {
    sources.push(`${buildImageUrl(media.formats.large.url)} ${media.formats.large.width}w`)
  }

  // Add original size
  if (media.width) {
    sources.push(`${buildImageUrl(media)} ${media.width}w`)
  }

  return sources.join(', ')
}
