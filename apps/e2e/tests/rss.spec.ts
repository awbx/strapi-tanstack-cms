import { expect, test, type Page } from '@playwright/test'

import { CLIENT_URL } from './helpers/env'

/*
 * The articles' RSS feeds (apps/client/src/lib/seo/feed.ts): /rss.xml in the
 * default locale, /fr/rss.xml in French, against the seeded articles.
 */
const ORIGIN = CLIENT_URL.replace(/\/+$/, '')

const FEEDS = {
  en: { path: '/rss.xml', list: '/articles', article: '/articles/remote-first-planning', title: 'How we run planning in a remote-first team' },
  fr: { path: '/fr/rss.xml', list: '/fr/articles', article: '/fr/articles/planifier-en-equipe-a-distance', title: 'Comment nous planifions dans une équipe à distance' },
} as const

/** The feed parsed by the browser: a malformed document yields <parsererror>. */
async function parseFeed(page: Page, xml: string) {
  return page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'application/xml')
    const channel = doc.querySelector('rss > channel')
    const text = (parent: Element | null | undefined, tag: string) => parent?.getElementsByTagName(tag)[0]?.textContent ?? null
    return {
      error: doc.getElementsByTagName('parsererror').length > 0,
      root: doc.documentElement.localName,
      version: doc.documentElement.getAttribute('version'),
      title: text(channel, 'title'),
      link: text(channel, 'link'),
      language: text(channel, 'language'),
      self: channel?.getElementsByTagNameNS('http://www.w3.org/2005/Atom', 'link')[0]?.getAttribute('href') ?? null,
      items: [...(channel?.getElementsByTagName('item') ?? [])].map((item) => ({
        title: text(item, 'title'),
        link: text(item, 'link'),
        guid: text(item, 'guid'),
        pubDate: text(item, 'pubDate'),
        description: text(item, 'description'),
        creator: item.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'creator')[0]?.textContent ?? null,
        enclosure: item.getElementsByTagName('enclosure')[0]?.getAttribute('url') ?? null,
      })),
    }
  }, xml)
}

for (const [locale, feed] of Object.entries(FEEDS)) {
  test(`${feed.path} is a valid RSS 2.0 feed listing a seeded ${locale} article`, async ({ page, request }) => {
    const response = await request.get(feed.path)
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toBe('application/rss+xml; charset=utf-8')
    expect(response.headers()['cache-control']).toBe('public, max-age=300')

    await page.goto('/robots.txt')
    const parsed = await parseFeed(page, await response.text())
    expect(parsed.error).toBe(false)
    expect(parsed.root).toBe('rss')
    expect(parsed.version).toBe('2.0')
    expect(parsed.title).toBeTruthy()
    expect(parsed.language).toBe(locale)
    expect(parsed.link).toBe(`${ORIGIN}${feed.list}`)
    expect(parsed.self).toBe(`${ORIGIN}${feed.path}`)

    const item = parsed.items.find((i) => i.link === `${ORIGIN}${feed.article}`)
    expect(item, 'the seeded article').toBeDefined()
    expect(item!.title).toBe(feed.title)
    expect(item!.guid).toBe(item!.link)
    expect(item!.pubDate).toMatch(/^\w{3}, \d{2} \w{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/)
    expect(item!.description).toBeTruthy()
    expect(item!.creator).toBe('Maya Okafor')
    expect(item!.enclosure).toMatch(/^https?:\/\//)
    // Only that language's articles.
    expect(parsed.items.every((i) => i.link!.startsWith(`${ORIGIN}${locale === 'en' ? '/articles/' : '/fr/articles/'}`))).toBe(true)
  })
}

test('the default locale\'s prefix redirects, an unknown one is a 404', async ({ request }) => {
  const redirect = await request.get('/en/rss.xml', { maxRedirects: 0 })
  expect(redirect.status()).toBe(301)
  expect(redirect.headers()['location']).toBe('/rss.xml')
  expect((await request.get('/xx/rss.xml')).status()).toBe(404)
})

test('pages announce their language\'s feed, and the articles list links to it', async ({ page }) => {
  await page.goto('/fr/articles')
  await expect(page.locator('head link[rel="alternate"][type="application/rss+xml"]')).toHaveAttribute('href', '/fr/rss.xml')
  await expect(page.getByRole('main').getByRole('link', { name: 'Flux RSS' })).toHaveAttribute('href', '/fr/rss.xml')

  await page.goto('/')
  await expect(page.locator('head link[rel="alternate"][type="application/rss+xml"]')).toHaveAttribute('href', '/rss.xml')
})
