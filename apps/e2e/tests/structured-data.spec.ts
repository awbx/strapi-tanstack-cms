import { expect, test, type Page } from '@playwright/test'

/*
 * JSON-LD and OpenGraph in the server-rendered head of a seeded article and
 * event (apps/strapi/src/bootstrap.ts).
 */
const ARTICLE = { slug: 'remote-first-planning', title: 'How we run planning in a remote-first team' }
const EVENT = { slug: 'spring-meetup-lisbon-2027', title: 'Acme Spring Meetup: Lisbon' }

type Thing = Record<string, unknown> & { '@type': string }

/** Every JSON-LD block of the page, parsed (a parse error fails the test). */
async function jsonLdOf(page: Page): Promise<Thing[]> {
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents()
  return blocks.map((text) => JSON.parse(text) as Thing)
}

const meta = (page: Page, property: string) => page.locator(`meta[property="${property}"]`)

test('an article has Article, BreadcrumbList, Organization and WebSite JSON-LD, and og:type article', async ({ page }) => {
  const response = await page.goto(`/articles/${ARTICLE.slug}`)
  expect(response?.status()).toBe(200)
  // In the server's HTML, before any script runs.
  const html = await response!.text()
  expect(html).toContain('application/ld+json')

  const things = await jsonLdOf(page)
  const types = things.map((t) => t['@type'])
  expect(types).toEqual(expect.arrayContaining(['Article', 'BreadcrumbList', 'Organization', 'WebSite']))

  const article = things.find((t) => t['@type'] === 'Article')!
  expect(article['@context']).toBe('https://schema.org')
  expect(article.headline).toBe(ARTICLE.title)
  expect(article.datePublished).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  const canonical = await page.locator('link[rel="canonical"]').getAttribute('href')
  expect(canonical).toMatch(new RegExp(`^https?://[^/]+/articles/${ARTICLE.slug}$`))
  expect(article.mainEntityOfPage).toEqual({ '@type': 'WebPage', '@id': canonical })

  const crumbs = things.find((t) => t['@type'] === 'BreadcrumbList')!.itemListElement as Array<{ position: number; name: string }>
  expect(crumbs.map((c) => c.position)).toEqual([1, 2, 3])
  expect(crumbs.at(-1)!.name).toBe(ARTICLE.title)

  await expect(meta(page, 'og:type')).toHaveAttribute('content', 'article')
  await expect(meta(page, 'og:url')).toHaveAttribute('content', canonical!)
  await expect(meta(page, 'article:published_time')).toHaveCount(1)
  await expect(meta(page, 'og:site_name')).toHaveCount(1)

  // Hydrated: still one of each.
  await page.waitForLoadState('networkidle')
  expect((await jsonLdOf(page)).filter((t) => t['@type'] === 'Article')).toHaveLength(1)
})

test('an event has Event JSON-LD and og:type website', async ({ page }) => {
  const response = await page.goto(`/events/${EVENT.slug}`)
  expect(response?.status()).toBe(200)
  const event = (await jsonLdOf(page)).find((t) => t['@type'] === 'Event')!
  expect(event.name).toBe(EVENT.title)
  expect(event.startDate).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  expect(String(event.eventStatus)).toMatch(/^https:\/\/schema\.org\/Event(Scheduled|Cancelled)$/)
  await expect(meta(page, 'og:type')).toHaveAttribute('content', 'website')
})
