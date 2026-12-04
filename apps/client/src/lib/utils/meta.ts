import type { Metadata as MetaMetadata } from '@/lib/strapi/types'
import { normalizeStrapiUrl } from './url'

export interface MetaDescriptor {
  title?: string
  name?: string
  property?: string
  content?: string
  charSet?: string
}

/**
 * Converts Strapi metadata to TanStack Router meta descriptors
 * Includes SEO, OpenGraph, and Twitter meta tags
 */
export function strapiMetadataToMeta(
  metadata?: MetaMetadata,
  options?: {
    titleSuffix?: string
    defaultTitle?: string
    defaultDescription?: string
  }
): MetaDescriptor[] {
  const title = metadata?.metaTitle ?? options?.defaultTitle ?? 'Page'
  const description = metadata?.metaDescription ?? options?.defaultDescription ?? ''
  const fullTitle = options?.titleSuffix ? `${title} ${options.titleSuffix}` : title

  const meta: MetaDescriptor[] = [
    // Basic meta
    { title: fullTitle },
    { name: 'description', content: description },
  ]

  // OpenGraph meta
  meta.push(
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    { property: 'og:type', content: 'website' }
  )

  // OpenGraph image
  if (metadata?.shareImage?.url) {
    meta.push({
      property: 'og:image',
      content: normalizeStrapiUrl(metadata.shareImage.url),
    })

    if (metadata.shareImage.width) {
      meta.push({ property: 'og:image:width', content: String(metadata.shareImage.width) })
    }
    if (metadata.shareImage.height) {
      meta.push({ property: 'og:image:height', content: String(metadata.shareImage.height) })
    }
    if (metadata.shareImage.alternativeText) {
      meta.push({ property: 'og:image:alt', content: metadata.shareImage.alternativeText })
    }
  }

  // Twitter Card meta
  meta.push(
    { name: 'twitter:card', content: metadata?.twitterCardType ?? 'summary' },
    { name: 'twitter:title', content: title },
    { name: 'twitter:description', content: description }
  )

  if (metadata?.twitterUsername) {
    meta.push({ name: 'twitter:site', content: `@${metadata.twitterUsername}` })
    meta.push({ name: 'twitter:creator', content: `@${metadata.twitterUsername}` })
  }

  if (metadata?.shareImage?.url) {
    meta.push({
      name: 'twitter:image',
      content: normalizeStrapiUrl(metadata.shareImage.url),
    })
  }

  return meta
}
