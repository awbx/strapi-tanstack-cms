import { describe, expect, it } from 'vitest'

import type { LocaleConfig } from '@/lib/i18n/locales'

import { FEED_SIZE, feedArticles, feedPath, rfc822, rssXml, xmlText, type FeedArticle, type FeedChannel, type FeedPaths } from './feed'

const config: LocaleConfig = {
  defaultLocale: 'en',
  locales: [
    { code: 'en', name: 'English (en)' },
    { code: 'fr', name: 'French (fr)' },
  ],
}
const ORIGIN = 'https://www.example.com'

const paths: FeedPaths = {
  article: (slug) => `/articles/${encodeURIComponent(slug)}`,
  list: '/articles',
  media: (url) => (url.startsWith('http') ? url : `https://cdn.example.com${url}`),
}

const channel = (locale = 'en', extra: Partial<FeedChannel> = {}): FeedChannel => ({
  title: 'Acme',
  description: 'News & notes',
  locale,
  config,
  origin: `${ORIGIN}/`,
  ...extra,
})

const article = (extra: Partial<FeedArticle> = {}): FeedArticle => ({
  title: 'Remote-first planning',
  slug: 'remote-first-planning',
  excerpt: 'How we plan.',
  authors: [{ name: 'Ada Lovelace' }],
  publishedAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-02T09:30:00.000Z',
  category: { name: 'Guides' },
  coverImage: { url: '/uploads/cover.jpg', mime: 'image/jpeg', size: 120.5 },
  metadata: { noindex: false },
  ...extra,
})

/** The text of each `<tag>` in `xml` (no nesting: enough for the feed's leaves). */
const all = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}(?: [^>]*)?>([^<]*)</${tag}>`, 'g'))].map((m) => m[1])

describe('feedPath', () => {
  it('is unprefixed in the default locale, prefixed in the others', () => {
    expect(feedPath('en', config)).toBe('/rss.xml')
    expect(feedPath('fr', config)).toBe('/fr/rss.xml')
  })
})

describe('rfc822', () => {
  it('formats a date for RSS, and drops what it cannot read', () => {
    expect(rfc822('2026-12-01T08:00:00.000Z')).toBe('Tue, 01 Dec 2026 08:00:00 GMT')
    expect(rfc822('not a date')).toBeUndefined()
    expect(rfc822(null)).toBeUndefined()
  })
})

describe('xmlText', () => {
  it('escapes markup and drops characters XML 1.0 forbids', () => {
    expect(xmlText(`a & b <i>"q"</i> 'x'`)).toBe('a &amp; b &lt;i&gt;&quot;q&quot;&lt;/i&gt; &apos;x&apos;')
    expect(xmlText('bell\u0007 tab\t nl\n ￾ é 🙂')).toBe('bell tab\t nl\n  é 🙂')
    expect(xmlText('lone \uD800 surrogate')).toBe('lone  surrogate')
  })
})

describe('feedArticles', () => {
  it('keeps listable articles, newest first, at most the feed size', () => {
    const many = Array.from({ length: FEED_SIZE + 5 }, (_, i) => article({ slug: `a-${i}`, publishedAt: new Date(Date.UTC(2026, 0, 1 + i)).toISOString() }))
    const listed = feedArticles([
      ...many,
      article({ slug: 'hidden', metadata: { noindex: true } }),
      article({ slug: null }),
      article({ slug: 'untitled', title: '' }),
    ])
    expect(listed).toHaveLength(FEED_SIZE)
    expect(listed[0]!.slug).toBe(`a-${FEED_SIZE + 4}`)
    expect(listed.some((a) => ['hidden', 'untitled'].includes(a.slug!))).toBe(false)
  })
})

describe('rssXml', () => {
  it('is an RSS 2.0 channel with self link, language and the newest change as lastBuildDate', () => {
    const xml = rssXml(channel(), [article(), article({ slug: 'older', publishedAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z' })], paths)
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<?xml-stylesheet type="text/xsl" href="/rss.xsl"?>\n')).toBe(true)
    expect(xml).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">')
    expect(xml).toContain(`<atom:link href="${ORIGIN}/rss.xml" rel="self" type="application/rss+xml"/>`)
    expect(all(xml, 'title')[0]).toBe('Acme')
    expect(all(xml, 'link')[0]).toBe(`${ORIGIN}/articles`)
    expect(all(xml, 'description')[0]).toBe('News &amp; notes')
    expect(all(xml, 'language')).toEqual(['en'])
    expect(all(xml, 'lastBuildDate')).toEqual(['Wed, 02 Dec 2026 09:30:00 GMT'])
  })

  it('lists each article with its canonical link, guid, date, excerpt, category, author and cover', () => {
    const xml = rssXml(channel(), [article()], paths)
    const item = xml.slice(xml.indexOf('<item>'), xml.indexOf('</item>'))
    const url = `${ORIGIN}/articles/remote-first-planning`
    expect(all(item, 'title')).toEqual(['Remote-first planning'])
    expect(all(item, 'link')).toEqual([url])
    expect(item).toContain(`<guid isPermaLink="true">${url}</guid>`)
    expect(all(item, 'pubDate')).toEqual(['Tue, 01 Dec 2026 08:00:00 GMT'])
    expect(all(item, 'description')).toEqual(['How we plan.'])
    expect(all(item, 'category')).toEqual(['Guides'])
    expect(all(item, 'dc:creator')).toEqual(['Ada Lovelace'])
    // Strapi's size is in kB.
    expect(item).toContain('<enclosure url="https://cdn.example.com/uploads/cover.jpg" length="123392" type="image/jpeg"/>')
  })

  it('builds another language\'s URLs under its prefix', () => {
    const xml = rssXml(channel('fr'), [article({ slug: 'planifier' })], paths)
    expect(xml).toContain(`<atom:link href="${ORIGIN}/fr/rss.xml" rel="self" type="application/rss+xml"/>`)
    expect(all(xml, 'link')).toEqual([`${ORIGIN}/fr/articles`, `${ORIGIN}/fr/articles/planifier`])
    expect(all(xml, 'language')).toEqual(['fr'])
  })

  it('leaves out what an article does not have, and noindex articles', () => {
    const xml = rssXml(
      channel('en', { description: '  ' }),
      [
        article({ excerpt: null, authors: [{ name: ' ' }], category: null, coverImage: null, publishedAt: null, updatedAt: null }),
        article({ slug: 'hidden', metadata: { noindex: true } }),
      ],
      paths,
    )
    const item = xml.slice(xml.indexOf('<item>'))
    for (const tag of ['description', 'category', 'dc:creator', 'enclosure', 'pubDate']) expect(item).not.toContain(`<${tag}`)
    expect(xml).not.toContain('hidden')
    expect(xml).not.toContain('<lastBuildDate>')
    // No description: the title stands in (the element is required).
    expect(all(xml, 'description')).toEqual(['Acme'])
  })

  it('has no items when nothing is published', () => {
    const xml = rssXml(channel(), [], paths)
    expect(xml).not.toContain('<item>')
    expect(xml).toContain('</channel>\n</rss>\n')
  })

  it('escapes every text and attribute', () => {
    const xml = rssXml(
      channel('en', { title: 'A <b>&</b> "Co"' }),
      [article({ title: 'Q&A <live>', slug: 'q&a "x"', excerpt: ']]> <script>alert(1)</script>', category: { name: 'R&D' }, authors: [{ name: 'O\'Brien & <co>' }], coverImage: { url: '/uploads/a&b.png', mime: 'image/png', size: 1 } })],
      paths,
    )
    expect(xml).not.toMatch(/<(script|b|live|co)>/)
    expect(xml).toContain('<title>A &lt;b&gt;&amp;&lt;/b&gt; &quot;Co&quot;</title>')
    expect(xml).toContain('<title>Q&amp;A &lt;live&gt;</title>')
    expect(xml).toContain(`<link>${ORIGIN}/articles/q%26a%20%22x%22</link>`)
    expect(xml).toContain('<description>]]&gt; &lt;script&gt;alert(1)&lt;/script&gt;</description>')
    expect(xml).toContain('<dc:creator>O&apos;Brien &amp; &lt;co&gt;</dc:creator>')
    expect(xml).toContain('url="https://cdn.example.com/uploads/a&amp;b.png"')
  })
})
