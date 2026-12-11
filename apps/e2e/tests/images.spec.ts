import { expect, test } from '@playwright/test'

/*
 * Uploaded images (README "Images"): a <picture> with AVIF and WebP sources
 * from the site's /api/image, Strapi's file as the fallback <img>, and the
 * page's main image loaded first. Seeded content (apps/strapi/src/bootstrap.ts).
 */
const ARTICLE = 'remote-first-planning'

test('an article cover is served as AVIF (or WebP) to a browser that accepts it', async ({ page }) => {
  const images: { url: string; type: string | undefined }[] = []
  page.on('response', (response) => {
    if (new URL(response.url()).pathname === '/api/image') images.push({ url: response.url(), type: response.headers()['content-type'] })
  })
  await page.goto(`/articles/${ARTICLE}`)

  const cover = page.locator('article picture').first()
  await expect(cover.locator('source[type="image/avif"]')).toHaveAttribute('srcset', /\/api\/image\?src=.+&w=\d+&f=avif/)
  await expect(cover.locator('source[type="image/webp"]')).toHaveAttribute('srcset', /\/api\/image\?src=.+&w=\d+&f=webp/)
  const img = cover.locator('img')
  // The fallback is Strapi's own file, with its size (no layout shift).
  await expect(img).toHaveAttribute('src', /\/uploads\//)
  await expect(img).toHaveAttribute('width', /^\d+$/)
  await expect(img).toHaveAttribute('height', /^\d+$/)
  // The detail page's cover is its LCP image.
  await expect(img).toHaveAttribute('fetchpriority', 'high')
  await expect(img).toHaveAttribute('loading', 'eager')

  // Chromium takes the first source it supports: the AVIF variant, decoded.
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0)
  const current = await img.evaluate((el: HTMLImageElement) => el.currentSrc)
  expect(current).toContain('/api/image?')
  expect(current).toContain('f=avif')
  expect(images.some((i) => i.url === current && i.type === 'image/avif')).toBe(true)

  // The same variant as WebP, for a browser without AVIF.
  const webp = await page.request.get(current.replace('f=avif', 'f=webp'))
  expect(webp.status()).toBe(200)
  expect(webp.headers()['content-type']).toBe('image/webp')
  expect(webp.headers()['cache-control']).toMatch(/public, max-age=\d+/)
})

test('the endpoint only converts our uploads', async ({ request }) => {
  const outside = await request.get('/api/image?src=https%3A%2F%2Fexample.com%2Fa.jpg&w=640&f=avif', { maxRedirects: 0 })
  expect(outside.status()).toBe(400)
  const oddWidth = await request.get('/api/image?src=%2Fuploads%2Fa.jpg&w=641&f=avif', { maxRedirects: 0 })
  expect(oddWidth.status()).toBe(400)
  // An upload it cannot read is not an error page: the browser is sent to the original.
  const missing = await request.get('/api/image?src=%2Fuploads%2Fnot-there.jpg&w=640&f=avif', { maxRedirects: 0 })
  expect(missing.status()).toBe(302)
  expect(missing.headers()['location']).toMatch(/\/uploads\/not-there\.jpg$/)
})

test("the home page's hero image loads first; images below the fold are lazy", async ({ page }) => {
  await page.goto('/')
  const hero = page.locator('main section').first().locator('picture img')
  await expect(hero).toHaveAttribute('fetchpriority', 'high')
  await expect(hero).toHaveAttribute('loading', 'eager')
  // Every other picture of the page waits until it is near the viewport.
  const others = page.locator('main picture img:not([fetchpriority="high"])')
  expect(await others.count()).toBeGreaterThan(0)
  for (const loading of await others.evaluateAll((els) => els.map((el) => el.getAttribute('loading')))) {
    expect(loading).toBe('lazy')
  }
})
