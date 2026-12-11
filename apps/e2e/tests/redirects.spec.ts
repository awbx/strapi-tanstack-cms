import { expect, test } from '@playwright/test'

import { ensureRedirect, publishArticle, renameArticle } from './helpers/strapi'

/*
 * Redirects managed in Strapi (README "Redirects"): applied by the client's
 * server before its pages, the query string kept; a published article's
 * slug change adds `old → new` on its own.
 */
const paragraph = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

test('a seeded redirect answers 301 to its target, query string kept', async ({ request }) => {
  const response = await request.get('/blog?utm_source=e2e', { maxRedirects: 0 })
  expect(response.status()).toBe(301)
  expect(response.headers()['location']).toBe('/articles?utm_source=e2e')

  // Not for other methods, nor for the API.
  expect((await request.post('/blog', { maxRedirects: 0 })).status()).not.toBe(301)
  expect((await request.get('/api/revalidate', { maxRedirects: 0 })).status()).not.toBe(301)
})

test('a path marked gone answers 410 with the "gone" page, not indexed', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await ensureRedirect({ from: '/e2e-gone', type: 'gone_410' })

  await expect.poll(async () => (await page.request.get('/e2e-gone', { maxRedirects: 0 })).status()).toBe(410)
  const response = await page.goto('/e2e-gone')
  expect(response?.status()).toBe(410)
  expect(response?.headers()['x-robots-tag']).toBe('noindex')
  await expect(page.getByRole('heading', { name: 'This page is gone', level: 1 })).toBeVisible()
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
  await page.waitForLoadState('networkidle')
  // Hydrated as rendered: the page is still the "gone" one.
  await expect(page.getByRole('heading', { name: 'This page is gone', level: 1 })).toBeVisible()
  expect(errors).toEqual([])
})

test("renaming a published article's slug makes the old URL redirect to the new one", async ({ request }) => {
  const slug = `e2e-redirect-${Date.now()}`
  const renamed = `${slug}-renamed`
  await publishArticle('Redirect me', slug, paragraph('An article whose slug changes.'))
  expect((await request.get(`/articles/${slug}`, { maxRedirects: 0 })).status()).toBe(200)

  await renameArticle(slug, renamed)

  // Strapi purges the client's redirect table on the change (POST /api/revalidate).
  await expect
    .poll(async () => {
      const response = await request.get(`/articles/${slug}`, { maxRedirects: 0 })
      return `${response.status()} ${response.headers()['location'] ?? ''}`
    })
    .toBe(`301 /articles/${renamed}`)
  const target = await request.get(`/articles/${slug}`)
  expect(target.status()).toBe(200)
  expect(target.url()).toMatch(new RegExp(`/articles/${renamed}$`))
})
