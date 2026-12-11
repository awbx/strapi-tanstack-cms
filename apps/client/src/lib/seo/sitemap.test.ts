import { describe, expect, it } from 'vitest'

import type { LocaleConfig } from '@/lib/i18n/locales'

import { escapeXml, lastmodOf, MAX_URLS, sitemapUrls, sitemapXml, type SitemapContent, type SitemapPaths } from './sitemap'

const config: LocaleConfig = {
  defaultLocale: 'en',
  locales: [
    { code: 'en', name: 'English (en)' },
    { code: 'fr', name: 'French (fr)' },
  ],
}
const ORIGIN = 'https://www.example.com'

// The app's own path builders (routes/-page.tsx, articles/-queries.ts, events/-queries.ts, tags/, authors/).
const paths: SitemapPaths = {
  page: (slug) => (slug ? `/${slug}` : '/'),
  article: (slug) => `/articles/${encodeURIComponent(slug)}`,
  event: (slug) => `/events/${encodeURIComponent(slug)}`,
  tag: (slug) => `/tags/${encodeURIComponent(slug)}`,
  author: (slug) => `/authors/${encodeURIComponent(slug)}`,
  form: (slug) => `/forms/${slug}`,
}

const content: SitemapContent = {
  config,
  pages: [
    { documentId: 'home', locale: 'en', slug: '', updatedAt: '2026-11-01T10:00:00.000Z' },
    { documentId: 'home', locale: 'fr', slug: '', updatedAt: '2026-11-02T10:00:00.000Z' },
    { documentId: 'about', locale: 'en', slug: 'about', updatedAt: '2026-10-01T10:00:00.000Z' },
    // Private or unroutable: never listed.
    { documentId: 'acc', locale: 'en', slug: 'account', updatedAt: '2026-10-01T10:00:00.000Z' },
    { documentId: 'nested', locale: 'en', slug: 'a/b', updatedAt: '2026-10-01T10:00:00.000Z' },
  ],
  articles: [
    { documentId: 'a1', locale: 'en', slug: 'remote-first-planning', updatedAt: '2026-12-01T08:00:00.000Z' },
    { documentId: 'a1', locale: 'fr', slug: 'planifier-en-equipe-a-distance', updatedAt: '2026-12-03T08:00:00.000Z' },
    { documentId: 'a2', locale: 'en', slug: 'q&a <special>', updatedAt: 'not a date' },
  ],
  events: [{ documentId: 'e1', locale: 'fr', slug: 'rencontre', updatedAt: null }],
  // A tag's slug is translated; an author's is the same in every language.
  tags: [
    { documentId: 't1', locale: 'en', slug: 'planning', updatedAt: '2026-12-01T08:00:00.000Z' },
    { documentId: 't1', locale: 'fr', slug: 'planification', updatedAt: '2026-12-01T08:00:00.000Z' },
  ],
  authors: [
    { documentId: 'p1', locale: 'en', slug: 'maya-okafor', updatedAt: '2026-12-01T08:00:00.000Z' },
    { documentId: 'p1', locale: 'fr', slug: 'maya-okafor', updatedAt: '2026-12-01T08:00:00.000Z' },
  ],
  // Public forms only (Strapi never lists unlisted or signed-in ones); `de` is not a language of the site.
  forms: [
    { slug: 'quote-request', locales: ['en', 'fr', 'de'], updatedAt: '2026-12-05T08:00:00.000Z' },
    { slug: 'survey', locales: ['fr'], updatedAt: null },
  ],
}

const { urls, truncated } = sitemapUrls(content, paths, `${ORIGIN}/`)
const byLoc = new Map(urls.map((url) => [url.loc, url]))

describe('sitemapUrls', () => {
  it('lists each published language version at its localized URL', () => {
    expect([...byLoc.keys()].sort()).toEqual(
      [
        `${ORIGIN}/`,
        `${ORIGIN}/fr`,
        `${ORIGIN}/about`,
        `${ORIGIN}/articles`,
        `${ORIGIN}/fr/articles`,
        `${ORIGIN}/articles/remote-first-planning`,
        `${ORIGIN}/fr/articles/planifier-en-equipe-a-distance`,
        `${ORIGIN}/articles/q%26a%20%3Cspecial%3E`,
        `${ORIGIN}/events`,
        `${ORIGIN}/fr/events`,
        `${ORIGIN}/fr/events/rencontre`,
        `${ORIGIN}/tags/planning`,
        `${ORIGIN}/fr/tags/planification`,
        `${ORIGIN}/authors/maya-okafor`,
        `${ORIGIN}/fr/authors/maya-okafor`,
        `${ORIGIN}/forms/quote-request`,
        `${ORIGIN}/fr/forms/quote-request`,
        `${ORIGIN}/fr/forms/survey`,
      ].sort(),
    )
    expect(truncated).toBe(false)
  })

  it('leaves out private paths and slugs the page route cannot serve', () => {
    expect(byLoc.has(`${ORIGIN}/account`)).toBe(false)
    expect([...byLoc.keys()].some((loc) => loc.includes('a/b'))).toBe(false)
  })

  it('gives each version its translations as hreflang alternates, plus x-default', () => {
    const expected = [
      { hreflang: 'en', href: `${ORIGIN}/articles/remote-first-planning` },
      { hreflang: 'fr', href: `${ORIGIN}/fr/articles/planifier-en-equipe-a-distance` },
      { hreflang: 'x-default', href: `${ORIGIN}/articles/remote-first-planning` },
    ]
    expect(byLoc.get(`${ORIGIN}/articles/remote-first-planning`)!.alternates).toEqual(expected)
    expect(byLoc.get(`${ORIGIN}/fr/articles/planifier-en-equipe-a-distance`)!.alternates).toEqual(expected)
    expect(byLoc.get(`${ORIGIN}/fr`)!.alternates).toEqual([
      { hreflang: 'en', href: `${ORIGIN}/` },
      { hreflang: 'fr', href: `${ORIGIN}/fr` },
      { hreflang: 'x-default', href: `${ORIGIN}/` },
    ])
  })

  it('lists tag and author pages with their translations as alternates', () => {
    expect(byLoc.get(`${ORIGIN}/fr/tags/planification`)!.alternates).toEqual([
      { hreflang: 'en', href: `${ORIGIN}/tags/planning` },
      { hreflang: 'fr', href: `${ORIGIN}/fr/tags/planification` },
      { hreflang: 'x-default', href: `${ORIGIN}/tags/planning` },
    ])
    expect(byLoc.get(`${ORIGIN}/authors/maya-okafor`)!.alternates.map((a) => a.href)).toEqual([
      `${ORIGIN}/authors/maya-okafor`,
      `${ORIGIN}/fr/authors/maya-okafor`,
      `${ORIGIN}/authors/maya-okafor`,
    ])
  })

  it('has no alternates for a document in one language', () => {
    expect(byLoc.get(`${ORIGIN}/about`)!.alternates).toEqual([])
    // Only in French: no x-default either (the default locale has no version).
    expect(byLoc.get(`${ORIGIN}/fr/events/rencontre`)!.alternates).toEqual([])
  })

  it('takes lastmod from updatedAt, and the newest item for a list', () => {
    expect(byLoc.get(`${ORIGIN}/fr/articles/planifier-en-equipe-a-distance`)!.lastmod).toBe('2026-12-03T08:00:00.000Z')
    expect(byLoc.get(`${ORIGIN}/articles/q%26a%20%3Cspecial%3E`)!.lastmod).toBeUndefined()
    expect(byLoc.get(`${ORIGIN}/articles`)!.lastmod).toBe('2026-12-01T08:00:00.000Z')
    expect(byLoc.get(`${ORIGIN}/fr/articles`)!.lastmod).toBe('2026-12-03T08:00:00.000Z')
    expect(byLoc.get(`${ORIGIN}/events`)!.lastmod).toBeUndefined()
    expect(byLoc.get(`${ORIGIN}/articles`)!.alternates.map((a) => a.hreflang)).toEqual(['en', 'fr', 'x-default'])
  })

  it('lists each public form in the languages it is written in', () => {
    expect(byLoc.get(`${ORIGIN}/forms/quote-request`)!.lastmod).toBe('2026-12-05T08:00:00.000Z')
    expect(byLoc.get(`${ORIGIN}/fr/forms/quote-request`)!.alternates.map((a) => a.hreflang)).toEqual(['en', 'fr', 'x-default'])
    expect(byLoc.has(`${ORIGIN}/fr/forms/survey`)).toBe(true)
    expect(byLoc.has(`${ORIGIN}/forms/survey`)).toBe(false)
    expect(urls.some((url) => url.loc.includes('/de/'))).toBe(false)
  })

  it('stops at the protocol limit', () => {
    const articles = Array.from({ length: MAX_URLS + 5 }, (_, i) => ({ documentId: `d${i}`, locale: 'en', slug: `s${i}`, updatedAt: null }))
    const result = sitemapUrls({ ...content, articles }, paths, ORIGIN)
    expect(result.urls).toHaveLength(MAX_URLS)
    expect(result.truncated).toBe(true)
  })
})

describe('lastmodOf', () => {
  it('normalizes to a W3C datetime', () => {
    expect(lastmodOf('2026-12-01T08:00:00+02:00')).toBe('2026-12-01T06:00:00.000Z')
    expect(lastmodOf('')).toBeUndefined()
    expect(lastmodOf(null)).toBeUndefined()
  })
})

describe('sitemapXml', () => {
  it('escapes XML special characters', () => {
    expect(escapeXml(`a&b<c>"d"'e'`)).toBe('a&amp;b&lt;c&gt;&quot;d&quot;&apos;e&apos;')
    const xml = sitemapXml([{ loc: 'https://x.test/?a=1&b=<2>', alternates: [{ hreflang: 'en', href: 'https://x.test/"q"' }] }])
    expect(xml).toContain('<loc>https://x.test/?a=1&amp;b=&lt;2&gt;</loc>')
    expect(xml).toContain('href="https://x.test/&quot;q&quot;"')
  })

  it('writes a urlset with the xhtml namespace, lastmod and hreflang links', () => {
    const xml = sitemapXml(urls)
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<?xml-stylesheet type="text/xsl" href="/sitemap.xsl"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">')).toBe(true)
    expect(xml).toContain(
      [
        '  <url>',
        `    <loc>${ORIGIN}/fr/articles/planifier-en-equipe-a-distance</loc>`,
        '    <lastmod>2026-12-03T08:00:00.000Z</lastmod>',
        `    <xhtml:link rel="alternate" hreflang="en" href="${ORIGIN}/articles/remote-first-planning"/>`,
        `    <xhtml:link rel="alternate" hreflang="fr" href="${ORIGIN}/fr/articles/planifier-en-equipe-a-distance"/>`,
        `    <xhtml:link rel="alternate" hreflang="x-default" href="${ORIGIN}/articles/remote-first-planning"/>`,
        '  </url>',
      ].join('\n'),
    )
    expect(xml.trimEnd().endsWith('</urlset>')).toBe(true)
    expect(xml.match(/<url>/g)).toHaveLength(urls.length)
  })

  it('is an empty urlset with no content', () => {
    expect(sitemapXml([])).toContain('<urlset')
    expect(sitemapXml([])).not.toContain('<url>')
  })
})
