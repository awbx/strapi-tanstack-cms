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

/**
 * A browser tab title with the site's name: `Sign in | Acme`. The page's
 * title alone when it already names the site (`About Acme`), the site's
 * name alone when the page has none.
 */
export function withSiteName(title: string | undefined, siteName: string): string {
  const page = title?.trim()
  const site = siteName.trim()
  if (!site) return page ?? ''
  if (!page) return site
  const escaped = site.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'u').test(page)) return page
  return `${page} | ${site}`
}

/** The site's name from the global settings' title suffix (`| Acme` or `Acme`), with a fallback. */
export function siteNameOf(metaTitleSuffix: string | null | undefined, fallback = 'Acme'): string {
  return metaTitleSuffix?.replace(/^[\s|·•–—-]+/, '').trim() || fallback
}
