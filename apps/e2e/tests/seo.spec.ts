import { expect, test } from '@playwright/test'

import { CLIENT_URL } from './helpers/env'

/*
 * /sitemap.xml and /robots.txt (apps/client/src/lib/seo). The e2e stack runs
 * with indexing on (SITE_INDEXING=true, SITE_URL=http://localhost:3000 in
 * docker-compose.e2e.yml), like production.
 */
const ORIGIN = CLIENT_URL.replace(/\/+$/, '')
const ARTICLE = { en: '/articles/remote-first-planning', fr: '/fr/articles/planifier-en-equipe-a-distance' }

test('the sitemap is valid XML and lists the home page and an article with its translation', async ({ page, request }) => {
  const response = await request.get('/sitemap.xml')
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toContain('application/xml')
  const xml = await response.text()

  // Parsed by the browser: a malformed document yields <parsererror>.
  await page.goto('/')
  const parsed = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'application/xml')
    const urls = [...doc.getElementsByTagNameNS('http://www.sitemaps.org/schemas/sitemap/0.9', 'url')].map((url) => ({
      loc: url.getElementsByTagNameNS('http://www.sitemaps.org/schemas/sitemap/0.9', 'loc')[0]?.textContent ?? '',
      lastmod: url.getElementsByTagNameNS('http://www.sitemaps.org/schemas/sitemap/0.9', 'lastmod')[0]?.textContent ?? null,
      alternates: [...url.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link')].map((link) => ({
        hreflang: link.getAttribute('hreflang'),
        href: link.getAttribute('href'),
      })),
    }))
    return { error: doc.getElementsByTagName('parsererror').length > 0, root: doc.documentElement.localName, urls }
  }, xml)

  expect(parsed.error).toBe(false)
  expect(parsed.root).toBe('urlset')
  const locs = parsed.urls.map((url) => url.loc)
  expect(locs).toContain(`${ORIGIN}/`)
  expect(locs).toContain(`${ORIGIN}/articles`)
  expect(locs).toContain(`${ORIGIN}/events`)

  const article = parsed.urls.find((url) => url.loc === `${ORIGIN}${ARTICLE.en}`)
  expect(article, 'the seeded article').toBeDefined()
  expect(article!.lastmod).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  expect(article!.alternates).toEqual(
    expect.arrayContaining([
      { hreflang: 'en', href: `${ORIGIN}${ARTICLE.en}` },
      { hreflang: 'fr', href: `${ORIGIN}${ARTICLE.fr}` },
      { hreflang: 'x-default', href: `${ORIGIN}${ARTICLE.en}` },
    ]),
  )
  expect(locs).toContain(`${ORIGIN}${ARTICLE.fr}`)
  // Private routes never.
  expect(locs.some((loc) => /\/(auth|account|requests|api)(\/|$)/.test(new URL(loc).pathname))).toBe(false)
})

test('robots.txt allows crawling but the private paths, and names the sitemap', async ({ request }) => {
  const response = await request.get('/robots.txt')
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toContain('text/plain')
  const lines = (await response.text()).split('\n')
  expect(lines).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`)
  expect(lines).toContain('Disallow: /auth/')
  expect(lines).not.toContain('Disallow: /')
})

test('with indexing on, pages carry no site-wide noindex', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0)
})
