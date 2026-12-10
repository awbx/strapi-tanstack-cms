import { expect, test } from '@playwright/test'

import { expectAccountPage, signInWithPhone } from './helpers/auth'

/*
 * The page cache (apps/client/src/lib/cache, README "Caching"): a visitor's
 * page is public and served from memory the second time; a signed-in
 * visitor's pages are private and never come from the cache.
 */
const PUBLIC = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300'

test('a public page is cacheable, and the second request is served from memory', async ({ request }) => {
  // A query string of its own: a fresh cache entry whatever ran before.
  const url = `/articles?e2e-cache=${Date.now()}`
  const first = await request.get(url)
  expect(first.status()).toBe(200)
  expect(first.headers()['cache-control']).toBe(PUBLIC)
  expect(first.headers()['vary']).toMatch(/cookie/i)

  await expect
    .poll(async () => (await request.get(url)).headers()['x-cache'], { message: 'the second visit comes from the cache' })
    .toBe('HIT')
  const again = await request.get(url)
  expect(again.headers()['cache-control']).toBe(PUBLIC)
})

test('a signed-in visitor gets private pages, never the cached one', async ({ page }) => {
  // Warm the visitor's copy of the home page first.
  await page.request.get('/')

  await page.goto('/auth/sign-in')
  const phoneNumber = await signInWithPhone(page)
  await expectAccountPage(page, phoneNumber)

  for (const path of ['/', '/account']) {
    const response = await page.request.get(path)
    expect(response.status(), path).toBe(200)
    expect(response.headers()['cache-control'], path).toBe('private, no-store')
    expect(response.headers()['x-cache'], path).toBe('BYPASS')
  }
})

test('the revalidate route refuses a call without the secret', async ({ request }) => {
  const response = await request.post('/api/revalidate')
  expect(response.status()).toBe(401)
})
