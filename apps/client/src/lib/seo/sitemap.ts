/**
 * The XML sitemap (`/sitemap.xml`): one `<url>` per published language
 * version of each page, article and event, per language version of each tag
 * and author that has published articles, plus the article and event lists
 * in every language, each with its `hreflang` alternates and `x-default`
 * (https://developers.google.com/search/docs/specialty/international/localized-versions#sitemap).
 *
 * One file, not an index: a template site stays far below the protocol's
 * 50,000 URLs and 50 MB per file. Past MAX_URLS the list is cut (and the
 * server logs it); a site that big splits it into a sitemap index.
 *
 * URLs come from the same helpers as the pages' own canonical and hreflang
 * links (lib/i18n), so the two always agree. Framework-free, unit-tested.
 */
import { documentAlternates, isUnlocalizedPath, localizeHref, pathAlternates, type LocaleConfig } from '@/lib/i18n/locales'
import { languageLinks } from '@/lib/i18n/seo'

import { isPrivatePath } from './indexing'

export const MAX_URLS = 50_000

/** One language version of a document, as Strapi lists it (`fields: slug, locale, updatedAt`). */
export interface SitemapVersion {
  documentId: string
  locale?: string | null
  slug?: string | null
  updatedAt?: string | null
}

export interface SitemapUrl {
  loc: string
  lastmod?: string
  /** hreflang → absolute URL, `x-default` included; empty for a page in one language. */
  alternates: Array<{ hreflang: string; href: string }>
}

interface Site {
  config: LocaleConfig
  origin: string
}

/** A W3C datetime, or undefined for a missing or unreadable date. */
export function lastmodOf(value: string | null | undefined): string | undefined {
  if (!value) return undefined
  const time = Date.parse(value)
  return Number.isNaN(time) ? undefined : new Date(time).toISOString()
}

function newest(a: string | undefined, b: string | undefined) {
  if (!a) return b
  if (!b) return a
  return a > b ? a : b
}

function hreflangLinks(alternates: Record<string, string>, locale: string, { config, origin }: Site) {
  return languageLinks(alternates, { locale, config, origin })
    .filter((link) => link.rel === 'alternate' && link.hrefLang)
    .map((link) => ({ hreflang: link.hrefLang!, href: link.href }))
}

/** Whether a document path belongs in the sitemap (not private, not an app path). */
function isPublicPath(path: string) {
  return !isPrivatePath(path) && !isUnlocalizedPath(path)
}

/**
 * The URLs of a content type's documents: each language version that exists
 * (a missing translation is served as the default's fallback, canonical to
 * it, so it is not listed), with the document's other versions as alternates.
 */
export function documentUrls(versions: readonly SitemapVersion[], toPath: (slug: string) => string, site: Site): SitemapUrl[] {
  const byDocument = new Map<string, SitemapVersion[]>()
  for (const version of versions) {
    if (typeof version.slug !== 'string' || !version.locale) continue
    const group = byDocument.get(version.documentId)
    if (group) group.push(version)
    else byDocument.set(version.documentId, [version])
  }
  const urls: SitemapUrl[] = []
  for (const [first, ...others] of byDocument.values()) {
    const alternates = documentAlternates({ ...first!, localizations: others }, toPath, site.config)
    for (const version of [first!, ...others]) {
      const path = alternates[version.locale!]
      if (!path || !isPublicPath(toPath(version.slug!))) continue
      urls.push({ loc: `${site.origin}${path}`, lastmod: lastmodOf(version.updatedAt), alternates: hreflangLinks(alternates, version.locale!, site) })
    }
  }
  return urls
}

/** A public form of the form builder (`GET /api/forms`): one document, its texts in `locales`. */
export interface SitemapForm {
  slug: string
  locales: readonly string[]
  updatedAt?: string | null
}

/** The pages of the public forms: one URL per language the form is written in (and the site has). Unlisted and signed-in forms are never listed by Strapi. */
export function formUrls(forms: readonly SitemapForm[], toPath: (slug: string) => string, site: Site): SitemapUrl[] {
  const urls: SitemapUrl[] = []
  for (const form of forms) {
    const alternates: Record<string, string> = {}
    for (const code of form.locales) {
      if (site.config.locales.some((locale) => locale.code === code)) alternates[code] = localizeHref(toPath(form.slug), code, site.config)
    }
    for (const [code, path] of Object.entries(alternates)) {
      urls.push({ loc: `${site.origin}${path}`, lastmod: lastmodOf(form.updatedAt), alternates: hreflangLinks(alternates, code, site) })
    }
  }
  return urls
}

/** A page that exists in every language (`/articles`): one URL per language, its lastmod the newest of `items` in that language. */
export function listUrls(path: string, items: readonly SitemapVersion[], site: Site): SitemapUrl[] {
  const alternates = pathAlternates(path, site.config)
  const latest = new Map<string, string | undefined>()
  for (const item of items) {
    if (item.locale) latest.set(item.locale, newest(latest.get(item.locale), lastmodOf(item.updatedAt)))
  }
  return site.config.locales.map(({ code }) => ({
    loc: `${site.origin}${alternates[code]}`,
    lastmod: latest.get(code),
    alternates: hreflangLinks(alternates, code, site),
  }))
}

const XML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }

export function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => XML_ESCAPES[char]!)
}

/** Browsers render the sitemap through it as a table (public/sitemap.xsl); crawlers ignore it. */
export const SITEMAP_STYLESHEET = '/sitemap.xsl'

/** The `<urlset>` document. */
export function sitemapXml(urls: readonly SitemapUrl[]): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<?xml-stylesheet type="text/xsl" href="${SITEMAP_STYLESHEET}"?>`,
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ]
  for (const url of urls) {
    lines.push('  <url>', `    <loc>${escapeXml(url.loc)}</loc>`)
    if (url.lastmod) lines.push(`    <lastmod>${escapeXml(url.lastmod)}</lastmod>`)
    for (const link of url.alternates) {
      lines.push(`    <xhtml:link rel="alternate" hreflang="${escapeXml(link.hreflang)}" href="${escapeXml(link.href)}"/>`)
    }
    lines.push('  </url>')
  }
  lines.push('</urlset>', '')
  return lines.join('\n')
}

export interface SitemapContent {
  config: LocaleConfig
  pages: readonly SitemapVersion[]
  articles: readonly SitemapVersion[]
  events: readonly SitemapVersion[]
  /** Tags and authors with at least one published article in that language. */
  tags?: readonly SitemapVersion[]
  authors?: readonly SitemapVersion[]
  /** Public forms (form builder on). */
  forms?: readonly SitemapForm[]
}

export interface SitemapPaths {
  page: (slug: string) => string
  article: (slug: string) => string
  event: (slug: string) => string
  tag: (slug: string) => string
  author: (slug: string) => string
  form?: (slug: string) => string
}

/** The list pages, the same in every language. */
export const LIST_PATHS = { articles: '/articles', events: '/events' } as const

/** Every URL of the site; at most MAX_URLS (`truncated` says whether some were left out). */
export function sitemapUrls(content: SitemapContent, paths: SitemapPaths, origin: string): { urls: SitemapUrl[]; truncated: boolean } {
  const site: Site = { config: content.config, origin: origin.replace(/\/+$/, '') }
  // The page route serves one path segment (`/$slug`): a slug with a slash would 404.
  const pages = content.pages.filter((page) => typeof page.slug === 'string' && !page.slug.includes('/'))
  const all = [
    ...documentUrls(pages, paths.page, site),
    ...listUrls(LIST_PATHS.articles, content.articles, site),
    ...documentUrls(content.articles, paths.article, site),
    ...listUrls(LIST_PATHS.events, content.events, site),
    ...documentUrls(content.events, paths.event, site),
    ...documentUrls(content.tags ?? [], paths.tag, site),
    ...documentUrls(content.authors ?? [], paths.author, site),
    ...(paths.form ? formUrls(content.forms ?? [], paths.form, site) : []),
  ]
  return { urls: all.slice(0, MAX_URLS), truncated: all.length > MAX_URLS }
}
