/**
 * The RSS 2.0 feed of the articles (`/rss.xml` for the default locale,
 * `/fr/rss.xml` for the others): the newest published articles of one
 * language, with the channel's title and description from that language's
 * Global (https://www.rssboard.org/rss-specification).
 *
 * Item links are the articles' canonical URLs, built like the sitemap's (lib/i18n),
 * so the three always agree. Entries their editor marked noindex are left
 * out. Framework-free, unit-tested.
 */
import { localizeHref, type LocaleConfig } from '@/lib/i18n/locales'

import { escapeXml } from './sitemap'

/** The feed's path in the default locale; `localizeHref` gives the others (`/fr/rss.xml`). */
export const FEED_PATH = '/rss.xml'

/** Items per feed. */
export const FEED_SIZE = 30

/** Browsers render the feed through it as a page (public/rss.xsl); feed readers ignore it. */
export const FEED_STYLESHEET = '/rss.xsl'

export const FEED_CONTENT_TYPE = 'application/rss+xml; charset=utf-8'

/** One published article as the feed reads it from Strapi. */
export interface FeedArticle {
  title?: string | null
  slug?: string | null
  excerpt?: string | null
  /** The byline, in order (the Author relation). */
  authors?: ReadonlyArray<{ name?: string | null }> | null
  publishedAt?: string | null
  updatedAt?: string | null
  category?: { name?: string | null } | null
  coverImage?: { url?: string | null; mime?: string | null; size?: number | null } | null
  metadata?: { noindex?: boolean | null } | null
}

export interface FeedChannel {
  /** The site's name (Global's title suffix). */
  title: string
  description?: string | null
  /** The feed's language (a Strapi locale code). */
  locale: string
  config: LocaleConfig
  /** Public origin, for absolute URLs. */
  origin: string
}

export interface FeedPaths {
  /** An article's unprefixed path from its slug. */
  article: (slug: string) => string
  /** The articles list's unprefixed path: the channel's link. */
  list: string
  /** An upload's absolute URL. */
  media: (url: string) => string
}

/** The feed's path in `locale`: `/rss.xml`, `/fr/rss.xml`. */
export function feedPath(locale: string, config: LocaleConfig): string {
  return localizeHref(FEED_PATH, locale, config)
}

/** An RFC 822 date (RSS's), or undefined for a missing or unreadable one. */
export function rfc822(value: string | null | undefined): string | undefined {
  if (!value) return undefined
  const time = Date.parse(value)
  return Number.isNaN(time) ? undefined : new Date(time).toUTCString()
}

// Characters XML 1.0 forbids (C0 controls but tab, LF, CR; lone surrogates; U+FFFE/F): dropped.
// eslint-disable-next-line no-control-regex
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

/** Text for an element or attribute: invalid characters dropped, the rest escaped. */
export function xmlText(value: string): string {
  return escapeXml(value.replace(INVALID_XML, ''))
}

/** Strapi's `size` is in kB; RSS's `length` in bytes. */
function enclosureLength(size: number | null | undefined) {
  return typeof size === 'number' && Number.isFinite(size) && size > 0 ? Math.round(size * 1024) : 0
}

function newest(values: Array<string | null | undefined>): string | undefined {
  let best: number | undefined
  for (const value of values) {
    const time = value ? Date.parse(value) : NaN
    if (!Number.isNaN(time) && (best === undefined || time > best)) best = time
  }
  return best === undefined ? undefined : new Date(best).toUTCString()
}

/** The articles that go in the feed: with a title and slug, not noindex, newest first, at most `limit`. */
export function feedArticles(articles: readonly FeedArticle[], limit = FEED_SIZE): FeedArticle[] {
  return articles
    .filter((a) => typeof a.slug === 'string' && a.slug && a.title && a.metadata?.noindex !== true)
    .sort((a, b) => (Date.parse(b.publishedAt ?? '') || 0) - (Date.parse(a.publishedAt ?? '') || 0))
    .slice(0, limit)
}

/** The `<rss>` document. */
export function rssXml(channel: FeedChannel, articles: readonly FeedArticle[], paths: FeedPaths): string {
  const origin = channel.origin.replace(/\/+$/, '')
  const url = (path: string) => `${origin}${localizeHref(path, channel.locale, channel.config)}`
  const items = feedArticles(articles)
  // Stable between requests: the newest change of a listed article.
  const lastBuildDate = newest(items.flatMap((a) => [a.updatedAt, a.publishedAt]))

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<?xml-stylesheet type="text/xsl" href="${FEED_STYLESHEET}"?>`,
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">',
    '  <channel>',
    `    <title>${xmlText(channel.title)}</title>`,
    `    <link>${xmlText(url(paths.list))}</link>`,
    `    <description>${xmlText(channel.description?.trim() || channel.title)}</description>`,
    `    <language>${xmlText(channel.locale)}</language>`,
    `    <atom:link href="${xmlText(url(FEED_PATH))}" rel="self" type="application/rss+xml"/>`,
  ]
  if (lastBuildDate) lines.push(`    <lastBuildDate>${lastBuildDate}</lastBuildDate>`)
  lines.push('    <docs>https://www.rssboard.org/rss-specification</docs>')

  for (const article of items) {
    const link = url(paths.article(article.slug!))
    lines.push('    <item>', `      <title>${xmlText(article.title!)}</title>`, `      <link>${xmlText(link)}</link>`)
    lines.push(`      <guid isPermaLink="true">${xmlText(link)}</guid>`)
    const pubDate = rfc822(article.publishedAt)
    if (pubDate) lines.push(`      <pubDate>${pubDate}</pubDate>`)
    if (article.excerpt?.trim()) lines.push(`      <description>${xmlText(article.excerpt.trim())}</description>`)
    if (article.category?.name?.trim()) lines.push(`      <category>${xmlText(article.category.name.trim())}</category>`)
    // RSS's <author> is an email address; a name goes in dc:creator.
    for (const author of article.authors ?? []) {
      if (author.name?.trim()) lines.push(`      <dc:creator>${xmlText(author.name.trim())}</dc:creator>`)
    }
    const cover = article.coverImage
    if (cover?.url && cover.mime?.startsWith('image/')) {
      lines.push(`      <enclosure url="${xmlText(paths.media(cover.url))}" length="${enclosureLength(cover.size)}" type="${xmlText(cover.mime)}"/>`)
    }
    lines.push('    </item>')
  }
  lines.push('  </channel>', '</rss>', '')
  return lines.join('\n')
}
