import { describe, expect, it } from 'vitest'

import {
  absoluteUrl,
  articleJsonLd,
  breadcrumbJsonLd,
  collectionPageJsonLd,
  eventJsonLd,
  jsonLd,
  organizationJsonLd,
  profilePageJsonLd,
  siteJsonLd,
  webSiteJsonLd,
  type SiteInfo,
} from './json-ld'

const site: SiteInfo = {
  origin: 'https://www.example.com',
  name: 'Acme',
  locale: 'fr',
  homePath: '/fr',
  logoUrl: 'https://cdn.example.com/logo.png',
}

const URL_ = 'https://www.example.com/fr/articles/bonjour'

/*
 * Offline check of the rules Google's Rich Results Test applies to these
 * types (developers.google.com/search/docs/appearance/structured-data):
 * required properties present, URLs absolute, dates ISO 8601. Returns the
 * problems found.
 */
function richResultProblems(data: Record<string, unknown>): string[] {
  const problems: string[] = []
  if (data['@context'] !== 'https://schema.org') problems.push('@context')
  const isoDate = (v: unknown) => typeof v === 'string' && !Number.isNaN(Date.parse(v)) && /^\d{4}-\d{2}-\d{2}/.test(v)
  const absolute = (v: unknown) => typeof v === 'string' && /^https?:\/\/[^/]/.test(v)
  const walk = (value: unknown, key = ''): void => {
    if (Array.isArray(value)) return value.forEach((v) => walk(v, key))
    if (value && typeof value === 'object') return Object.entries(value).forEach(([k, v]) => walk(v, k))
    if (['url', 'item', '@id', 'logo'].includes(key) && !absolute(value)) problems.push(`${key} not absolute: ${String(value)}`)
    if (key === 'image' && !absolute(value)) problems.push(`image not absolute: ${String(value)}`)
  }
  walk(data)
  switch (data['@type']) {
    case 'Article': {
      if (!data.headline) problems.push('Article.headline')
      if (data.datePublished && !isoDate(data.datePublished)) problems.push('Article.datePublished')
      if (data.dateModified && !isoDate(data.dateModified)) problems.push('Article.dateModified')
      const authors = [data.author ?? []].flat() as Array<Record<string, unknown>>
      for (const author of authors) if (!author.name && !author['@id']) problems.push('Article.author.name')
      break
    }
    case 'ProfilePage': {
      const person = data.mainEntity as Record<string, unknown> | undefined
      if (person?.['@type'] !== 'Person' || !person.name) problems.push('ProfilePage.mainEntity.name')
      break
    }
    case 'CollectionPage': {
      if (!data.name) problems.push('CollectionPage.name')
      break
    }
    case 'Event': {
      if (!data.name) problems.push('Event.name')
      if (!isoDate(data.startDate)) problems.push('Event.startDate')
      const location = data.location as Record<string, unknown> | undefined
      if (!location) problems.push('Event.location')
      else if (location['@type'] === 'Place' && !location.address) problems.push('Event.location.address')
      else if (location['@type'] === 'VirtualLocation' && !location.url) problems.push('Event.location.url')
      break
    }
    case 'WebSite': {
      const action = data.potentialAction as Record<string, unknown> | undefined
      if (action) {
        const template = (action.target as Record<string, unknown> | undefined)?.urlTemplate
        if (action['@type'] !== 'SearchAction') problems.push('WebSite.potentialAction @type')
        if (!absolute(template) || !String(template).includes('{search_term_string}')) problems.push('SearchAction.target.urlTemplate')
        if (action['query-input'] !== 'required name=search_term_string') problems.push('SearchAction.query-input')
      }
      break
    }
    case 'BreadcrumbList': {
      const items = data.itemListElement as Array<Record<string, unknown>>
      if (!items?.length) problems.push('BreadcrumbList.itemListElement')
      items?.forEach((item, i) => {
        if (item.position !== i + 1) problems.push(`ListItem ${i} position`)
        if (!item.name) problems.push(`ListItem ${i} name`)
      })
      break
    }
  }
  return problems
}

const ld = (thing: Parameters<typeof jsonLd>[0]) => jsonLd(thing)['script:ld+json'] as unknown as Record<string, unknown>

describe('absoluteUrl', () => {
  it('puts paths on the origin and keeps absolute URLs', () => {
    expect(absoluteUrl('/fr/about', 'https://x.test/')).toBe('https://x.test/fr/about')
    expect(absoluteUrl('about', 'https://x.test')).toBe('https://x.test/about')
    expect(absoluteUrl('https://cdn.test/a.png', 'https://x.test')).toBe('https://cdn.test/a.png')
    expect(absoluteUrl('//cdn.test/a.png', 'https://x.test')).toBe('https://cdn.test/a.png')
  })
})

describe('jsonLd', () => {
  it('adds the context and drops undefined fields', () => {
    const entry = jsonLd({ '@type': 'BreadcrumbList', itemListElement: [] })
    expect(entry['script:ld+json']).toEqual({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [] })
    expect(JSON.stringify(jsonLd(organizationJsonLd({ ...site, logoUrl: null })))).not.toContain('logo')
  })
})

describe('Organization and WebSite', () => {
  it('describes the site from Global', () => {
    expect(organizationJsonLd(site)).toEqual({
      '@type': 'Organization',
      '@id': 'https://www.example.com/#organization',
      name: 'Acme',
      url: 'https://www.example.com/',
      logo: { '@type': 'ImageObject', url: 'https://cdn.example.com/logo.png' },
      sameAs: undefined,
    })
    expect(webSiteJsonLd(site)).toEqual({
      '@type': 'WebSite',
      '@id': 'https://www.example.com/#website',
      name: 'Acme',
      url: 'https://www.example.com/fr',
      inLanguage: 'fr',
      publisher: { '@id': 'https://www.example.com/#organization' },
    })
  })

  it('has no SearchAction when site search is off (no search path)', () => {
    expect(JSON.stringify(siteJsonLd(site))).not.toContain('SearchAction')
    expect(JSON.stringify(siteJsonLd({ ...site, searchPath: null }))).not.toContain('SearchAction')
    expect(siteJsonLd(site).map((m) => richResultProblems(m['script:ld+json'] as never))).toEqual([[], []])
  })

  it("points its SearchAction at the page's language's search page", () => {
    expect(webSiteJsonLd({ ...site, searchPath: '/fr/search' }).potentialAction).toEqual({
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: 'https://www.example.com/fr/search?q={search_term_string}' },
      'query-input': 'required name=search_term_string',
    })
    const english = { ...site, locale: 'en', homePath: '/', searchPath: '/search' }
    expect(webSiteJsonLd(english).potentialAction?.target.urlTemplate).toBe('https://www.example.com/search?q={search_term_string}')
    expect(siteJsonLd(english).map((m) => richResultProblems(m['script:ld+json'] as never))).toEqual([[], []])
  })

  it('makes a Strapi upload path absolute', () => {
    expect(organizationJsonLd({ ...site, logoUrl: 'https://cdn.example.com/x.png' }).logo?.url).toBe('https://cdn.example.com/x.png')
    expect(organizationJsonLd({ ...site, logoUrl: '/uploads/logo.png' }).logo?.url).toMatch(/^https?:\/\/[^/]+\/uploads\/logo\.png$/)
  })
})

describe('articleJsonLd', () => {
  const article = {
    title: 'Bonjour </script><script>alert(1)</script>',
    excerpt: 'Un article',
    authors: [{ name: 'Ada Lovelace', path: '/fr/authors/ada-lovelace' }],
    publishedAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-02T10:00:00.000Z',
    locale: 'fr',
    category: { name: 'News' },
    images: ['https://cdn.example.com/share.png', 'https://cdn.example.com/cover.png', 'https://cdn.example.com/share.png', null],
  }

  it('maps the article fields', () => {
    expect(articleJsonLd(article, { url: URL_, site })).toEqual({
      '@type': 'Article',
      headline: article.title,
      description: 'Un article',
      image: ['https://cdn.example.com/share.png', 'https://cdn.example.com/cover.png'],
      datePublished: '2026-03-01T10:00:00.000Z',
      dateModified: '2026-03-02T10:00:00.000Z',
      author: { '@type': 'Person', name: 'Ada Lovelace', url: 'https://www.example.com/fr/authors/ada-lovelace' },
      publisher: {
        '@type': 'Organization',
        '@id': 'https://www.example.com/#organization',
        name: 'Acme',
        logo: { '@type': 'ImageObject', url: 'https://cdn.example.com/logo.png' },
      },
      inLanguage: 'fr',
      articleSection: 'News',
      url: URL_,
      mainEntityOfPage: { '@type': 'WebPage', '@id': URL_ },
    })
    expect(richResultProblems(ld(articleJsonLd(article, { url: URL_, site })))).toEqual([])
  })

  it('credits the organization without an author, and uses publishedAt as modified', () => {
    const data = articleJsonLd({ title: 'T', authors: [{ name: '  ' }], publishedAt: '2026-03-01T10:00:00.000Z' }, { url: URL_, site })
    expect(data.author).toEqual({ '@id': 'https://www.example.com/#organization' })
    expect(data.dateModified).toBe('2026-03-01T10:00:00.000Z')
    expect(data.image).toBeUndefined()
    expect(data.inLanguage).toBe('fr')
  })

  it('lists every author, each with their page', () => {
    const data = articleJsonLd(
      { title: 'T', authors: [{ name: 'Ada', path: '/authors/ada' }, { name: 'Grace', path: null }] },
      { url: URL_, site },
    )
    expect(ld(data).author).toEqual([
      { '@type': 'Person', name: 'Ada', url: 'https://www.example.com/authors/ada' },
      { '@type': 'Person', name: 'Grace' },
    ])
    expect(richResultProblems(ld(data))).toEqual([])
  })

  it('serializes as JSON the router can escape (no raw </script> left after escaping)', () => {
    // The router's escapeHtml: < > & as \u escapes, still valid JSON.
    const escaped = JSON.stringify(jsonLd(articleJsonLd(article, { url: URL_, site }))['script:ld+json']).replace(
      /[&<>]/g,
      (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
    )
    expect(escaped).not.toContain('</script')
    expect(JSON.parse(escaped).headline).toBe(article.title)
  })
})

describe('eventJsonLd', () => {
  const event = {
    title: 'Meetup',
    excerpt: 'A meetup',
    startDate: '2026-05-01T18:00:00.000Z',
    endDate: '2026-05-01T21:00:00.000Z',
    location: 'Station F, Paris',
    organizer: 'Acme Events',
    eventStatus: 'upcoming',
    registrationUrl: 'https://tickets.example.com/meetup',
    locale: 'en',
    images: ['https://cdn.example.com/cover.png'],
  }
  const url = 'https://www.example.com/events/meetup'

  it('maps a venue event', () => {
    expect(eventJsonLd(event, { url, site })).toEqual({
      '@type': 'Event',
      name: 'Meetup',
      description: 'A meetup',
      startDate: event.startDate,
      endDate: event.endDate,
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: { '@type': 'Place', name: 'Station F, Paris', address: 'Station F, Paris' },
      image: ['https://cdn.example.com/cover.png'],
      organizer: { '@type': 'Organization', name: 'Acme Events' },
      offers: { '@type': 'Offer', url: 'https://tickets.example.com/meetup' },
      inLanguage: 'en',
      url,
    })
    expect(richResultProblems(ld(eventJsonLd(event, { url, site })))).toEqual([])
  })

  it('an online event: a URL as location', () => {
    const data = eventJsonLd({ ...event, location: 'https://meet.example.com/room' }, { url, site })
    expect(data.location).toEqual({ '@type': 'VirtualLocation', url: 'https://meet.example.com/room' })
    expect(data.eventAttendanceMode).toBe('https://schema.org/OnlineEventAttendanceMode')
    expect(richResultProblems(ld(data))).toEqual([])
  })

  it('cancelled, no organizer, no location, no registration', () => {
    const data = eventJsonLd(
      { title: 'X', startDate: event.startDate, eventStatus: 'cancelled', location: null, organizer: null, registrationUrl: '/register' },
      { url, site },
    )
    expect(data.eventStatus).toBe('https://schema.org/EventCancelled')
    expect(data.organizer).toEqual({ '@id': 'https://www.example.com/#organization' })
    expect(data.location).toBeUndefined()
    expect(data.eventAttendanceMode).toBeUndefined()
    expect(data.offers).toBeUndefined()
    // Google requires a location: the checker reports it.
    expect(richResultProblems(ld(data))).toEqual(['Event.location'])
  })
})

describe('breadcrumbJsonLd', () => {
  it('numbers the crumbs from 1 with absolute URLs', () => {
    const data = breadcrumbJsonLd(
      [
        { name: 'Home', path: '/fr' },
        { name: 'Articles', path: '/fr/articles' },
        { name: 'Bonjour', path: URL_ },
      ],
      site.origin,
    )
    expect(data.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.example.com/fr' },
      { '@type': 'ListItem', position: 2, name: 'Articles', item: 'https://www.example.com/fr/articles' },
      { '@type': 'ListItem', position: 3, name: 'Bonjour', item: URL_ },
    ])
    expect(richResultProblems(ld(data))).toEqual([])
  })
})

describe('profilePageJsonLd', () => {
  const url = 'https://www.example.com/fr/authors/ada-lovelace'

  it('is a ProfilePage about the Person: role, bio, avatar and profiles elsewhere', () => {
    const data = profilePageJsonLd(
      {
        name: 'Ada Lovelace',
        role: 'Ingénieure',
        bio: 'Écrit sur les machines.',
        avatarUrl: '/uploads/ada.jpg',
        links: ['https://example.org/ada', 'mailto:ada@example.com', 'https://example.org/ada', null],
        updatedAt: '2026-03-02T10:00:00.000Z',
        locale: 'fr',
      },
      { url, site },
    )
    expect(data).toMatchObject({
      '@type': 'ProfilePage',
      url,
      inLanguage: 'fr',
      dateModified: '2026-03-02T10:00:00.000Z',
      isPartOf: { '@id': 'https://www.example.com/#website' },
      mainEntity: {
        '@type': 'Person',
        '@id': `${url}#person`,
        name: 'Ada Lovelace',
        url,
        jobTitle: 'Ingénieure',
        description: 'Écrit sur les machines.',
        sameAs: ['https://example.org/ada'],
      },
    })
    expect(data.mainEntity.image).toMatch(/^https?:\/\/[^/]+\/uploads\/ada\.jpg$/)
    expect(richResultProblems(ld(data))).toEqual([])
  })

  it('leaves out what the author does not have', () => {
    const data = ld(profilePageJsonLd({ name: 'Ada', role: ' ', bio: null }, { url, site }))
    expect(data.mainEntity).toEqual({ '@type': 'Person', '@id': `${url}#person`, name: 'Ada', url })
  })
})

describe('collectionPageJsonLd', () => {
  const url = 'https://www.example.com/fr/tags/planification'

  it('is a CollectionPage listing the articles, URLs absolute', () => {
    const data = collectionPageJsonLd(
      { name: 'Planification', description: 'Feuilles de route', locale: 'fr', items: [{ name: 'A', path: '/fr/articles/a' }, { name: 'B', path: '/fr/articles/b' }] },
      { url, site },
    )
    expect(data).toEqual({
      '@type': 'CollectionPage',
      url,
      name: 'Planification',
      description: 'Feuilles de route',
      inLanguage: 'fr',
      isPartOf: { '@id': 'https://www.example.com/#website' },
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: 2,
        itemListElement: [
          { '@type': 'ListItem', position: 1, url: 'https://www.example.com/fr/articles/a', name: 'A' },
          { '@type': 'ListItem', position: 2, url: 'https://www.example.com/fr/articles/b', name: 'B' },
        ],
      },
    })
    expect(richResultProblems(ld(data))).toEqual([])
    expect(collectionPageJsonLd({ name: 'Empty' }, { url, site }).mainEntity).toBeUndefined()
  })
})
