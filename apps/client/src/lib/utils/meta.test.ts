import { describe, expect, it } from 'vitest'

import type { Global, Media, Metadata } from '@/lib/strapi/types'

import { jsonLd } from './json-ld'
import {
  metaPropertyName,
  repeatedMeta,
  seoHead,
  seoSiteOf,
  siteNameOf,
  strapiMetadataToMeta,
  withCanonical,
  withSiteName,
  type MetaDescriptor,
} from './meta'

describe('withSiteName', () => {
  it('adds the site name after the page title', () => {
    expect(withSiteName('Sign in', 'Acme')).toBe('Sign in | Acme')
  })

  it('is the site name alone without a page title', () => {
    expect(withSiteName(undefined, 'Acme')).toBe('Acme')
    expect(withSiteName('  ', 'Acme')).toBe('Acme')
  })

  it('never repeats the site name', () => {
    expect(withSiteName('Acme', 'Acme')).toBe('Acme')
    expect(withSiteName('Pricing | Acme', 'Acme')).toBe('Pricing | Acme')
    expect(withSiteName("À propos d'Acme", 'Acme')).toBe("À propos d'Acme")
  })

  it('appends when the name is only part of a word', () => {
    expect(withSiteName('Acmeology', 'Acme')).toBe('Acmeology | Acme')
  })
})

describe('siteNameOf', () => {
  it('reads the name from the title suffix, separator or not', () => {
    expect(siteNameOf('Acme')).toBe('Acme')
    expect(siteNameOf('| Acme')).toBe('Acme')
    expect(siteNameOf(' — Acme ')).toBe('Acme')
  })

  it('falls back when the suffix is empty', () => {
    expect(siteNameOf(null)).toBe('Acme')
    expect(siteNameOf('', 'Site')).toBe('Site')
  })
})

describe('strapiMetadataToMeta', () => {
  const image = (url: string, extra: Partial<Media> = {}) =>
    ({ url, width: 2000, height: 1000, alternativeText: `alt ${url}`, caption: null, formats: null, mime: 'image/png', ...extra }) as Media
  const metadata = (extra: Partial<Metadata> = {}) =>
    ({
      metaTitle: 'Hello',
      metaDescription: 'World',
      twitterCardType: 'summary',
      twitterUsername: null,
      noindex: false,
      canonicalUrl: null,
      shareImage: null,
      ...extra,
    }) as Metadata
  const find = (meta: MetaDescriptor[], key: string) => meta.filter((m) => (m.property ?? m.name) === key).map((m) => m.content)
  const props = (meta: MetaDescriptor[], key: string) =>
    meta.filter((m) => m.property && metaPropertyName(m.property) === key).map((m) => m.content)

  it('is og:type website with a summary card and no image by default', () => {
    const meta = strapiMetadataToMeta(metadata())
    expect(find(meta, 'og:type')).toEqual(['website'])
    expect(find(meta, 'twitter:card')).toEqual(['summary'])
    expect(find(meta, 'og:image')).toEqual([])
    expect(find(meta, 'robots')).toEqual([])
  })

  it('article: og:type article with published, modified, section and tags', () => {
    const meta = strapiMetadataToMeta(metadata(), {
      type: 'article',
      article: { publishedTime: '2026-01-01T00:00:00.000Z', modifiedTime: '2026-01-02T00:00:00.000Z', section: 'News', tags: ['a', 'b'] },
    })
    expect(find(meta, 'og:type')).toEqual(['article'])
    expect(find(meta, 'article:published_time')).toEqual(['2026-01-01T00:00:00.000Z'])
    expect(find(meta, 'article:modified_time')).toEqual(['2026-01-02T00:00:00.000Z'])
    expect(find(meta, 'article:section')).toEqual(['News'])
    expect(props(meta, 'article:tag')).toEqual(['a', 'b'])
    // Distinct keys, so the router keeps every one.
    const keys = meta.filter((m) => m.property).map((m) => m.property)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('og:url, og:locale and its alternates', () => {
    const meta = strapiMetadataToMeta(metadata(), { url: 'https://x.test/fr/a', locale: 'fr', alternateLocales: ['en', 'fr', 'pt-BR'] })
    expect(find(meta, 'og:url')).toEqual(['https://x.test/fr/a'])
    expect(find(meta, 'og:locale')).toEqual(['fr'])
    expect(props(meta, 'og:locale:alternate')).toEqual(['en', 'pt_BR'])
  })

  it('share image: metadata, then cover, then the site default, absolute, with size and alt', () => {
    const share = image('/uploads/share.png')
    const cover = image('https://cdn.test/cover.png')
    const fallback = image('https://cdn.test/default.png')
    const opts = { origin: 'https://x.test' }
    const fromShare = strapiMetadataToMeta(metadata({ shareImage: share }), { ...opts, fallbackImages: [cover, fallback] })
    expect(find(fromShare, 'og:image')[0]).toMatch(/^https?:\/\/.+\/uploads\/share\.png$/)
    const fromCover = strapiMetadataToMeta(metadata(), { ...opts, fallbackImages: [cover, fallback] })
    expect(find(fromCover, 'og:image')).toEqual(['https://cdn.test/cover.png'])
    expect(find(fromCover, 'og:image:width')).toEqual(['2000'])
    expect(find(fromCover, 'og:image:height')).toEqual(['1000'])
    expect(find(fromCover, 'og:image:alt')).toEqual(['alt https://cdn.test/cover.png'])
    expect(find(fromCover, 'twitter:image')).toEqual(['https://cdn.test/cover.png'])
    expect(find(fromCover, 'twitter:card')).toEqual(['summary_large_image'])
    const fromDefault = strapiMetadataToMeta(metadata(), { ...opts, fallbackImages: [null, fallback] })
    expect(find(fromDefault, 'og:image')).toEqual(['https://cdn.test/default.png'])
  })

  it("prefers Strapi's large format", () => {
    const formats = { large: { url: 'https://cdn.test/large_big.png', width: 1000, height: 500 } } as unknown as Media['formats']
    const meta = strapiMetadataToMeta(metadata({ shareImage: image('https://cdn.test/big.png', { formats }) }))
    expect(find(meta, 'og:image')).toEqual(['https://cdn.test/large_big.png'])
    expect(find(meta, 'og:image:width')).toEqual(['1000'])
  })

  it('keeps an app or player card the editor chose', () => {
    const meta = strapiMetadataToMeta(metadata({ twitterCardType: 'player', shareImage: image('https://c.test/a.png') }))
    expect(find(meta, 'twitter:card')).toEqual(['player'])
  })

  it("twitter:site falls back to the site's account; creator only from the entry", () => {
    const site = strapiMetadataToMeta(metadata(), { twitterUsername: '@acme' })
    expect(find(site, 'twitter:site')).toEqual(['@acme'])
    expect(find(site, 'twitter:creator')).toEqual([])
    const entry = strapiMetadataToMeta(metadata({ twitterUsername: 'ada' }), { twitterUsername: 'acme' })
    expect(find(entry, 'twitter:creator')).toEqual(['@ada'])
  })

  it('noindex from the entry', () => {
    expect(find(strapiMetadataToMeta(metadata({ noindex: true })), 'robots')).toEqual(['noindex'])
  })
})

describe('withCanonical', () => {
  const links = [
    { rel: 'canonical', href: 'https://x.test/a' },
    { rel: 'alternate', hrefLang: 'fr', href: 'https://x.test/fr/a' },
  ]

  it('keeps the computed canonical without a valid override', () => {
    expect(withCanonical(links, null, 'https://x.test')).toEqual({ links, canonical: 'https://x.test/a' })
    expect(withCanonical(links, 'not a url', 'https://x.test').canonical).toBe('https://x.test/a')
    expect(withCanonical(links, '//evil.test/x', 'https://x.test').canonical).toBe('https://x.test/a')
  })

  it('replaces it with an absolute URL or a site path, keeping hreflang', () => {
    const absolute = withCanonical(links, 'https://other.test/b', 'https://x.test')
    expect(absolute.canonical).toBe('https://other.test/b')
    expect(absolute.links).toEqual([{ rel: 'canonical', href: 'https://other.test/b' }, links[1]])
    expect(withCanonical(links, '/b', 'https://x.test').canonical).toBe('https://x.test/b')
  })
})

describe('seoHead', () => {
  const site = {
    origin: 'https://x.test',
    name: 'Acme',
    locale: 'fr',
    homePath: '/fr',
    defaultImage: { url: 'https://cdn.test/default.png', width: 1200, height: 630, alternativeText: 'Acme' } as Media,
  }
  const languages = {
    links: [
      { rel: 'canonical', href: 'https://x.test/fr/a' },
      { rel: 'alternate', hrefLang: 'en', href: 'https://x.test/a' },
      { rel: 'alternate', hrefLang: 'fr', href: 'https://x.test/fr/a' },
      { rel: 'alternate', hrefLang: 'x-default', href: 'https://x.test/a' },
    ],
  }

  it('ties og:url, og:locale, the default image and JSON-LD to the canonical URL', () => {
    const head = seoHead({
      title: 'A',
      languages,
      site,
      jsonLd: (url) => [jsonLd({ '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'A', item: url }] })],
    })
    const meta = head.meta as MetaDescriptor[]
    const value = (key: string) => meta.filter((m) => m.property === key || m.name === key).map((m) => m.content)
    expect(value('og:url')).toEqual(['https://x.test/fr/a'])
    expect(value('og:locale')).toEqual(['fr'])
    expect(value('og:locale:alternate')).toEqual(['en'])
    expect(value('og:image')).toEqual(['https://cdn.test/default.png'])
    expect(value('og:type')).toEqual(['website'])
    const ld = head.meta.find((m) => 'script:ld+json' in m) as unknown as { 'script:ld+json': { itemListElement: Array<{ item: string }> } }
    expect(ld['script:ld+json'].itemListElement[0]!.item).toBe('https://x.test/fr/a')
    expect(head.links).toEqual(languages.links)
  })

  it("honours the entry's canonical override and noindex", () => {
    const head = seoHead({
      title: 'A',
      metadata: {
        metaTitle: 'A',
        metaDescription: '',
        twitterCardType: 'summary',
        twitterUsername: null,
        noindex: true,
        canonicalUrl: '/a',
        shareImage: null,
      } as Metadata,
      languages,
      site,
    })
    const meta = head.meta as MetaDescriptor[]
    expect(head.links[0]).toEqual({ rel: 'canonical', href: 'https://x.test/a' })
    expect(head.links.filter((l) => l.rel === 'canonical')).toHaveLength(1)
    expect(meta.find((m) => m.property === 'og:url')?.content).toBe('https://x.test/a')
    expect(meta.find((m) => m.name === 'robots')?.content).toBe('noindex')
  })
})

describe('seoSiteOf', () => {
  it('reads the name, logo, default image and home path from Global', () => {
    const config = {
      defaultLocale: 'en',
      locales: [
        { code: 'en', name: 'English' },
        { code: 'fr', name: 'French' },
      ],
    }
    const global = {
      metaTitleSuffix: '| Acme',
      navbar: { logo: { url: 'https://cdn.test/logo.png' } },
      favicon: { url: 'https://cdn.test/favicon.png' },
      metadata: { shareImage: { url: 'https://cdn.test/share.png' }, twitterUsername: 'acme' },
    } as unknown as Global
    expect(seoSiteOf(global, { siteOrigin: 'https://x.test', locale: 'fr', localeConfig: config, searchEnabled: true })).toEqual({
      origin: 'https://x.test',
      name: 'Acme',
      locale: 'fr',
      homePath: '/fr',
      searchPath: '/fr/search',
      logoUrl: 'https://cdn.test/logo.png',
      defaultImage: { url: 'https://cdn.test/share.png' },
      twitterUsername: 'acme',
    })
    expect(seoSiteOf(null, { siteOrigin: 'https://x.test', locale: 'en', localeConfig: config, searchEnabled: true })).toMatchObject({
      name: 'Acme',
      homePath: '/',
      searchPath: '/search',
      logoUrl: null,
    })
  })

  it('has no search path when site search is off', () => {
    const config = { defaultLocale: 'en', locales: [{ code: 'en', name: 'English' }] }
    expect(seoSiteOf(null, { siteOrigin: 'https://x.test', locale: 'en', localeConfig: config, searchEnabled: false }).searchPath).toBeNull()
  })
})

describe('repeated properties', () => {
  it('suffixes repeats and strips the suffix back', () => {
    expect(repeatedMeta('article:tag', ['a', 'b']).map((m) => m.property)).toEqual(['article:tag', 'article:tag~1'])
    expect(metaPropertyName('og:locale:alternate~2')).toBe('og:locale:alternate')
    expect(metaPropertyName('og:title')).toBe('og:title')
  })
})
