import { expect, test, type Page } from '@playwright/test'

import { publishArticle } from './helpers/strapi'

/*
 * Cookie consent (apps/client/src/lib/consent) and consent-gated analytics
 * (lib/analytics). The e2e stack configures Plausible with a script URL on a
 * host that does not exist (ANALYTICS_SCRIPT_URL in docker-compose.e2e.yml);
 * Playwright answers it, so the test sees exactly when the browser asks.
 *
 * Every other spec starts with a stored "necessary + preferences" answer
 * (playwright.config.ts); these start with none.
 */
test.use({ storageState: { cookies: [], origins: [] } })

const PROVIDER_SCRIPT = 'script[data-analytics-provider]'
const ANALYTICS_HOST = '**/analytics.e2e.test/**'

/** Answers the provider's script and counts its requests. */
async function fakeAnalytics(page: Page) {
  const requests: string[] = []
  await page.route(ANALYTICS_HOST, async (route) => {
    requests.push(route.request().url())
    await route.fulfill({ contentType: 'application/javascript', body: 'window.__e2eAnalytics = (window.plausible && window.plausible.q || []).length;' })
  })
  return requests
}

const banner = (page: Page) => page.getByTestId('consent-banner')
const consentCookie = async (page: Page) => (await page.context().cookies()).find((cookie) => cookie.name === 'cms_consent')

test.beforeEach(async ({ request }) => {
  const config = await (await request.get('/app-config')).text()
  test.skip(!config.includes('"ANALYTICS_PROVIDER":"plausible"'), 'the stack has no analytics provider configured (ANALYTICS_PROVIDER=plausible)')
})

test('first visit: the banner, and no analytics script', async ({ page }) => {
  const requests = await fakeAnalytics(page)
  const response = await page.goto('/')
  // Server-rendered: no flash on hydration.
  expect(await response!.text()).toContain('data-testid="consent-banner"')
  await expect(banner(page)).toBeVisible()
  await expect(banner(page).getByRole('button', { name: 'Reject all' })).toBeVisible()
  await expect(banner(page).getByRole('button', { name: 'Accept all' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await expect(page.locator(PROVIDER_SCRIPT)).toHaveCount(0)
  expect(requests).toEqual([])
})

test('Reject all hides the banner for good, still no analytics', async ({ page }) => {
  const requests = await fakeAnalytics(page)
  await page.goto('/')
  await banner(page).getByRole('button', { name: 'Reject all' }).click()
  await expect(banner(page)).toBeHidden()

  const cookie = await consentCookie(page)
  expect(cookie?.value).toMatch(/^1\.1\.\d+\.-\.[\w-]+$/)
  expect(cookie?.sameSite).toBe('Lax')
  expect(cookie!.expires * 1000 - Date.now()).toBeGreaterThan(150 * 24 * 3600 * 1000)

  const reloaded = await page.reload()
  expect(await reloaded!.text()).not.toContain('data-testid="consent-banner"')
  await expect(banner(page)).toBeHidden()
  await page.waitForLoadState('networkidle')
  await expect(page.locator(PROVIDER_SCRIPT)).toHaveCount(0)
  expect(requests).toEqual([])
})

test('Customize, allow analytics: the provider loads at once; withdrawing from the footer removes it', async ({ page }) => {
  const requests = await fakeAnalytics(page)
  await page.goto('/')
  await banner(page).getByRole('button', { name: 'Customize' }).click()

  const dialog = page.getByRole('dialog', { name: 'Cookie settings' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('switch', { name: 'Strictly necessary' })).toBeDisabled()
  const analytics = dialog.getByRole('switch', { name: 'Analytics' })
  await expect(analytics).toHaveAttribute('aria-checked', 'false')
  await analytics.click()
  await dialog.getByRole('button', { name: 'Save choices' }).click()
  await expect(dialog).toBeHidden()
  await expect(banner(page)).toBeHidden()

  // Loaded without a reload, with the page consent was given on queued.
  await expect(page.locator(PROVIDER_SCRIPT)).toHaveAttribute('src', /analytics\.e2e\.test/)
  await expect.poll(() => requests.length).toBe(1)
  await expect.poll(() => page.evaluate(() => (window as unknown as { __e2eAnalytics?: number }).__e2eAnalytics)).toBe(1)
  expect((await consentCookie(page))?.value).toMatch(/^1\.1\.\d+\.a\./)

  // The footer's "Cookie settings" reopens the dialog with the saved choices.
  await page.getByRole('contentinfo').getByRole('button', { name: 'Cookie settings' }).click()
  await expect(dialog).toBeVisible()
  await expect(analytics).toHaveAttribute('aria-checked', 'true')
  await analytics.click()
  await dialog.getByRole('button', { name: 'Save choices' }).click()
  await expect(page.locator(PROVIDER_SCRIPT)).toHaveCount(0)
})

test('the footer link reopens the dialog after Accept all, and Escape closes it', async ({ page }) => {
  await fakeAnalytics(page)
  await page.goto('/')
  await banner(page).getByRole('button', { name: 'Accept all' }).click()
  await expect(banner(page)).toBeHidden()
  const settings = page.getByRole('contentinfo').getByRole('button', { name: 'Cookie settings' })
  await settings.click()
  const dialog = page.getByRole('dialog', { name: 'Cookie settings' })
  await expect(dialog.getByRole('switch', { name: 'Marketing and embedded content' })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(settings).toBeFocused()
})

test('a YouTube video waits for marketing consent behind a placeholder', async ({ page }) => {
  const slug = 'e2e-consent-video'
  await publishArticle('A video behind consent', slug, {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Watch this.' }] },
      { type: 'youtube', attrs: { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Demo video' } },
    ],
  })
  // Never reach YouTube from the test.
  await page.route('**/*youtube*.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<p>player</p>' }))

  await page.goto(`/articles/${slug}`)
  const placeholder = page.getByTestId('video-placeholder')
  await expect(placeholder).toBeVisible()
  await expect(placeholder.getByRole('button', { name: 'Load video (sets cookies)' })).toBeVisible()
  await expect(page.locator('iframe[src*="youtube"]')).toHaveCount(0)

  await banner(page).getByRole('button', { name: 'Accept all' }).click()
  await expect(page.locator('iframe[src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"]')).toBeVisible()
  await expect(placeholder).toBeHidden()
})

test.describe('with Global Privacy Control', () => {
  test.use({ extraHTTPHeaders: { 'Sec-GPC': '1' } })

  test('no banner, and analytics stays off', async ({ page }) => {
    const requests = await fakeAnalytics(page)
    const response = await page.goto('/')
    expect(await response!.text()).not.toContain('data-testid="consent-banner"')
    await page.waitForLoadState('networkidle')
    await expect(banner(page)).toBeHidden()
    await expect(page.locator(PROVIDER_SCRIPT)).toHaveCount(0)
    expect(requests).toEqual([])
  })
})

test('the banner speaks the page language', async ({ page }) => {
  await page.goto('/fr')
  await expect(banner(page).getByRole('button', { name: 'Tout refuser' })).toBeVisible()
  await expect(banner(page).getByRole('button', { name: 'Tout accepter' })).toBeVisible()
})
