import { expect, test, type Page } from '@playwright/test'

/*
 * The site's security headers and Content-Security-Policy (README "Security
 * headers and uploads", apps/client/src/lib/security/headers.ts), enforced:
 * pages work with it (hydration, the theme script, images, the consent
 * banner), and nothing it blocks is needed.
 */

function cspViolations(page: Page) {
  const violations: string[] = []
  page.on('console', (message) => {
    if (/Content Security Policy|Content-Security-Policy/i.test(message.text())) violations.push(message.text())
  })
  return violations
}

test('every page has the security headers and a nonce-based policy', async ({ page }) => {
  const violations = cspViolations(page)
  const response = await page.goto('/')
  const headers = response!.headers()
  expect(headers['x-content-type-options']).toBe('nosniff')
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin')
  expect(headers['permissions-policy']).toContain('camera=()')

  const policy = headers['content-security-policy']
  expect(policy).toBeTruthy()
  const nonce = /'nonce-([^']+)'/.exec(policy)?.[1]
  expect(nonce).toBeTruthy()
  expect(policy).not.toMatch(/script-src[^;]*'unsafe-inline'/)
  expect(policy).toContain('frame-ancestors')

  // Every inline script the server rendered carries the nonce.
  const inline = await page.locator('script:not([src]):not([type="application/ld+json"])').evaluateAll((scripts) =>
    scripts.map((script) => (script as HTMLScriptElement).nonce),
  )
  expect(inline.length).toBeGreaterThan(0)
  for (const value of inline) expect(value).toBe(nonce)

  // Hydrated (React handles clicks) and the images load under the policy.
  await expect(page.locator('html')).toHaveAttribute('lang', /.+/)
  await page.waitForLoadState('networkidle')
  expect(violations).toEqual([])

  // A second request renders with a new nonce (or is the cached page with its own policy).
  const again = await page.request.get('/articles')
  expect(again.headers()['content-security-policy']).toMatch(/'nonce-[^']+'/)
})

test('client-side navigation and an article page run without CSP violations', async ({ page }) => {
  const violations = cspViolations(page)
  await page.goto('/articles')
  await page.locator('main a[href^="/articles/"]').first().click()
  await expect(page).toHaveURL(/\/articles\/.+/)
  await page.waitForLoadState('networkidle')
  expect(violations).toEqual([])
})

test('API responses and redirects get the headers too', async ({ request }) => {
  const robots = await request.get('/robots.txt')
  expect(robots.headers()['x-content-type-options']).toBe('nosniff')
  const image = await request.get('/api/image?src=%2Fuploads%2Fa.jpg%3Fx%3D1&w=640&f=avif', { maxRedirects: 0 })
  // A source with a query string is refused (one file, one cache key).
  expect(image.status()).toBe(400)
  expect(image.headers()['x-content-type-options']).toBe('nosniff')
})
