import { SEARCH_FEATURES } from '@cms/shared'

import type { LinkDescriptor, PageLanguages } from '@/lib/i18n/seo'
import { localizeHref, type LocaleConfig } from '@/lib/i18n/locales'
import type { Global, Media, Metadata as MetaMetadata } from '@/lib/strapi/types'

import { absoluteUrl, mediaUrl, type JsonLdMeta, type SiteInfo } from './json-ld'

export interface MetaDescriptor {
  title?: string
  name?: string
  property?: string
  content?: string
  charSet?: string
}

export type HeadMeta = MetaDescriptor | JsonLdMeta

// ─── Repeated properties ────────────────────────────────────────────────────

/*
 * The router keeps one meta tag per `name`/`property` (a child route's
 * replaces its parent's), so a property that OpenGraph allows several times
 * (`og:locale:alternate`, `article:tag`) is emitted as `og:locale:alternate~1`,
 * `~2`, … and SiteHeadContent writes the real name back.
 */
const REPEAT = '~'

/** One tag per value for a property that may repeat. */
export function repeatedMeta(property: string, values: readonly string[]): MetaDescriptor[] {
  return values.map((content, i) => ({ property: i ? `${property}${REPEAT}${i}` : property, content }))
}

/** A meta tag's real `property` (without the repeat suffix). */
export function metaPropertyName(property: string): string {
  const at = property.indexOf(REPEAT)
  return at === -1 ? property : property.slice(0, at)
}

// ─── Site ───────────────────────────────────────────────────────────────────

/** The site's SEO defaults, loaded with a page (Global): JSON-LD site info plus share defaults. */
export interface SeoSite extends SiteInfo {
  /** Global's share image: the last fallback. */
  defaultImage?: Media | null
  twitterUsername?: string | null
}

/** The site's SEO defaults from Global (null when it is missing: a fresh database). */
export function seoSiteOf(
  global: Global | null | undefined,
  {
    siteOrigin,
    locale,
    localeConfig,
    searchEnabled = SEARCH_FEATURES.enabled,
  }: { siteOrigin: string; locale: string; localeConfig: LocaleConfig; searchEnabled?: boolean },
): SeoSite {
  return {
    origin: siteOrigin,
    name: siteNameOf(global?.metaTitleSuffix),
    locale,
    homePath: localizeHref('/', locale, localeConfig),
    searchPath: searchEnabled ? localizeHref('/search', locale, localeConfig) : null,
    logoUrl: global?.navbar?.logo?.url ?? global?.favicon?.url ?? null,
    defaultImage: global?.metadata?.shareImage ?? null,
    twitterUsername: global?.metadata?.twitterUsername ?? null,
  }
}

/** `og:locale` from a Strapi locale code: `en`, `pt-BR` → `pt_BR`. */
export function ogLocale(code: string): string {
  return code.replace(/-/g, '_')
}

// ─── Share image ────────────────────────────────────────────────────────────

export interface ShareImage {
  url: string
  width?: number | null
  height?: number | null
  alt?: string | null
}

/**
 * The first image of `candidates` as a share image (the entry's share image,
 * then its cover, then the site's default): Strapi's `large` format when it
 * has one (lighter than the original, still over 1000px), else the original.
 */
export function pickShareImage(...candidates: Array<Media | null | undefined>): ShareImage | null {
  const media = candidates.find((m): m is Media => !!m?.url)
  if (!media) return null
  const large = (media.formats as Record<string, { url: string; width?: number; height?: number }> | null | undefined)?.large
  const source = large?.url ? large : media
  return { url: source.url, width: source.width ?? null, height: source.height ?? null, alt: media.alternativeText ?? null }
}

// ─── Page meta ──────────────────────────────────────────────────────────────

export interface MetaOptions {
  titleSuffix?: string
  defaultTitle?: string
  defaultDescription?: string
  /** `og:type`: `article` adds the `article:*` properties. Default `website`. */
  type?: 'website' | 'article'
  /** The page's canonical URL, absolute: `og:url`. */
  url?: string
  /** Origin for image paths (absolute `og:image`). */
  origin?: string
  /** The page's language and its other languages (Strapi codes). */
  locale?: string
  alternateLocales?: readonly string[]
  /** Images after the metadata's share image: the cover, then the site default. */
  fallbackImages?: Array<Media | null | undefined>
  /** The site's Twitter account when the entry names none. */
  twitterUsername?: string | null
  noindex?: boolean
  article?: {
    publishedTime?: string | null
    modifiedTime?: string | null
    section?: string | null
    tags?: readonly string[]
  }
}

/**
 * Converts Strapi metadata to TanStack Router meta descriptors
 * Includes SEO, OpenGraph, and Twitter meta tags
 */
export function strapiMetadataToMeta(metadata?: MetaMetadata | null, options: MetaOptions = {}): MetaDescriptor[] {
  const title = metadata?.metaTitle || options.defaultTitle || 'Page'
  const description = metadata?.metaDescription || options.defaultDescription || ''
  const fullTitle = options.titleSuffix ? `${title} ${options.titleSuffix}` : title
  const type = options.type ?? 'website'
  const image = pickShareImage(metadata?.shareImage, ...(options.fallbackImages ?? []))
  const imageUrl = image ? (options.origin ? mediaUrl(image.url, options.origin) : image.url) : null

  const meta: MetaDescriptor[] = [{ title: fullTitle }, { name: 'description', content: description }]

  if (options.noindex || metadata?.noindex) meta.push({ name: 'robots', content: 'noindex' })

  // OpenGraph
  meta.push(
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    { property: 'og:type', content: type },
  )
  if (options.url) meta.push({ property: 'og:url', content: options.url })
  if (options.locale) {
    meta.push({ property: 'og:locale', content: ogLocale(options.locale) })
    const others = (options.alternateLocales ?? []).filter((l) => l !== options.locale).map(ogLocale)
    meta.push(...repeatedMeta('og:locale:alternate', others))
  }
  if (image && imageUrl) {
    meta.push({ property: 'og:image', content: imageUrl })
    if (image.width) meta.push({ property: 'og:image:width', content: String(image.width) })
    if (image.height) meta.push({ property: 'og:image:height', content: String(image.height) })
    if (image.alt) meta.push({ property: 'og:image:alt', content: image.alt })
  }
  if (type === 'article' && options.article) {
    const { publishedTime, modifiedTime, section, tags } = options.article
    if (publishedTime) meta.push({ property: 'article:published_time', content: publishedTime })
    if (modifiedTime) meta.push({ property: 'article:modified_time', content: modifiedTime })
    if (section) meta.push({ property: 'article:section', content: section })
    if (tags?.length) meta.push(...repeatedMeta('article:tag', tags))
  }

  // Twitter: a large card whenever there is an image (unless the editor chose
  // an app or player card); a summary without one.
  const chosen = metadata?.twitterCardType
  const card = !imageUrl ? 'summary' : chosen && chosen !== 'summary' ? chosen : 'summary_large_image'
  meta.push(
    { name: 'twitter:card', content: card },
    { name: 'twitter:title', content: title },
    { name: 'twitter:description', content: description },
  )
  const username = (metadata?.twitterUsername || options.twitterUsername)?.replace(/^@/, '')
  if (username) {
    meta.push({ name: 'twitter:site', content: `@${username}` })
    if (metadata?.twitterUsername) meta.push({ name: 'twitter:creator', content: `@${username}` })
  }
  if (imageUrl) {
    meta.push({ name: 'twitter:image', content: imageUrl })
    if (image?.alt) meta.push({ name: 'twitter:image:alt', content: image.alt })
  }

  return meta
}

// ─── Canonical ──────────────────────────────────────────────────────────────

/**
 * The page's links with the editor's canonical override (`canonicalUrl`: an
 * absolute URL or a site path) in place of the computed one; and the
 * canonical URL (for `og:url`).
 */
export function withCanonical(
  links: readonly LinkDescriptor[],
  override: string | null | undefined,
  origin: string,
): { links: LinkDescriptor[]; canonical: string | undefined } {
  const wanted = override?.trim()
  const custom = wanted && /^(https?:\/\/|\/)/i.test(wanted) && !wanted.startsWith('//') ? absoluteUrl(wanted, origin) : undefined
  if (!custom) return { links: [...links], canonical: links.find((l) => l.rel === 'canonical')?.href }
  const rest = links.filter((l) => l.rel !== 'canonical')
  return { links: [{ rel: 'canonical', href: custom }, ...rest], canonical: custom }
}

// ─── A page's head ──────────────────────────────────────────────────────────

export interface SeoHeadInput {
  metadata?: MetaMetadata | null
  title: string
  description?: string | null
  /** The loader's language links (canonical, hreflang). */
  languages: Pick<PageLanguages, 'links'>
  site: SeoSite
  /** Images after the metadata's share image (the cover); the site default comes last. */
  images?: Array<Media | null | undefined>
  type?: 'website' | 'article'
  article?: MetaOptions['article']
  /** Structured data for the page, given its canonical URL. */
  jsonLd?: (url: string) => JsonLdMeta[]
}

/** A content page's `head()`: title, description, OpenGraph, Twitter, robots, canonical and hreflang links, JSON-LD. */
export function seoHead(input: SeoHeadInput): { meta: HeadMeta[]; links: LinkDescriptor[] } {
  const { site } = input
  const { links, canonical } = withCanonical(input.languages.links, input.metadata?.canonicalUrl, site.origin)
  const alternateLocales = links.filter((l) => l.rel === 'alternate' && l.hrefLang && l.hrefLang !== 'x-default').map((l) => l.hrefLang!)
  const url = canonical ?? absoluteUrl('/', site.origin)
  const meta: HeadMeta[] = strapiMetadataToMeta(input.metadata, {
    defaultTitle: input.title,
    defaultDescription: input.description ?? undefined,
    type: input.type,
    url: canonical,
    origin: site.origin,
    locale: site.locale,
    alternateLocales,
    fallbackImages: [...(input.images ?? []), site.defaultImage],
    twitterUsername: site.twitterUsername,
    article: input.article,
  })
  if (input.jsonLd) meta.push(...input.jsonLd(url))
  return { meta, links }
}

// ─── Titles ─────────────────────────────────────────────────────────────────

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
