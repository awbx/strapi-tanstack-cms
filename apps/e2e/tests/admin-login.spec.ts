import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

import { STRAPI_ADMIN, STRAPI_URL } from './helpers/env'

/*
 * The admin's sign-in screens in the site's sign-in design
 * (apps/strapi/src/admin/extensions/auth-screens): brand elements, axe
 * (serious or critical fails) in light and dark at 1440 and 390 px, then a
 * real sign-in. These screens are styled from outside Strapi (it has no way
 * to replace them), so this spec is also the alarm for a Strapi upgrade that
 * changes their markup: the data attributes below stop appearing.
 *
 * On an empty database Strapi shows the first-admin form instead: the spec
 * registers STRAPI_ADMIN through it (the same account the API helpers use).
 */

const LOGIN = `${STRAPI_URL}/admin/auth/login`
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

type Theme = 'light' | 'dark'

/** Strapi's theme follows the system by default: the colour scheme before the page loads. */
async function open(page: Page, url: string, theme: Theme = 'light') {
  await page.emulateMedia({ colorScheme: theme })
  await page.goto(url)
  await expect(page.locator('html[data-acme-auth]')).toHaveAttribute('data-acme-auth-mode', theme)
  await page.waitForLoadState('networkidle')
}

/** Registers the first admin through the form when the database has none (Strapi redirects there). */
async function ensureAdmin(page: Page) {
  const init = await page.request.get(`${STRAPI_URL}/admin/init`)
  if ((await init.json()).data?.hasAdmin) return
  await page.goto(LOGIN)
  await page.waitForURL(/\/admin\/auth\/register-admin/)
  await expect(page.locator('html')).toHaveAttribute('data-acme-auth', 'register-admin')
  await expect(page.getByRole('heading', { level: 1 })).toHaveAttribute('data-acme-eyebrow', 'First setup')
  await page.waitForLoadState('networkidle')
  await axe(page, 'admin first-admin registration')
  await page.getByLabel('First name').fill('E2E')
  await page.getByLabel('Last name').fill('Admin')
  await page.getByLabel('Email').fill(STRAPI_ADMIN.email)
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(STRAPI_ADMIN.password)
  await page.getByLabel('Confirm Password').fill(STRAPI_ADMIN.password)
  await page.getByRole('button', { name: "Let's start" }).click()
  await page.waitForURL((url) => !url.pathname.includes('/auth/'))
  // Signed in: forget it, so the tests below start signed out.
  await page.context().clearCookies()
  await page.evaluate(() => localStorage.clear())
}

async function axe(page: Page, name: string) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  for (const v of results.violations.filter((v) => !blocking.includes(v))) {
    test.info().annotations.push({ type: `axe ${v.impact}`, description: `${name}: ${v.id} ${v.help}` })
  }
  const report = blocking.map((v) => `${v.impact} ${v.id}: ${v.help}\n${v.nodes.map((n) => `  ${n.target.join(' ')}`).join('\n')}`)
  expect(report, `${name}: serious or critical axe violations`).toEqual([])
}

test.describe('admin sign-in screens', () => {
  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext()
    await ensureAdmin(await context.newPage())
    await context.close()
  })

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1440, 390]) {
      test(`login: brand and axe, ${theme}, ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 })
        await open(page, LOGIN, theme)

        await expect(page.locator('html')).toHaveAttribute('data-acme-auth', 'login')
        await expect(page.locator('[data-acme-auth-brand] svg')).toBeVisible()
        const panel = page.locator('[data-acme-auth-panel]')
        if (width >= 1024) {
          await expect(panel).toBeVisible()
          await expect(panel).toHaveAttribute('aria-hidden', 'true')
          await expect(panel).toContainText('warm welcome.')
        } else {
          await expect(panel).toBeHidden()
        }

        const h1 = page.getByRole('heading', { level: 1 })
        await expect(h1).toHaveText('Welcome to Acme')
        await expect(h1).toHaveAttribute('data-acme-eyebrow', 'Welcome back')
        expect(await h1.evaluate((el) => getComputedStyle(el).fontFamily)).toContain('Fraunces')
        expect(await h1.evaluate((el) => getComputedStyle(el).textAlign)).toBe('left')

        await expect(page.getByLabel('Email')).toBeVisible()
        const submit = page.getByRole('button', { name: 'Sign in', exact: true })
        await expect(submit).toBeVisible()
        // The site's pill button, 48px tall.
        const box = await submit.evaluate((el) => ({ radius: parseFloat(getComputedStyle(el).borderTopLeftRadius), height: el.getBoundingClientRect().height }))
        expect(box.radius).toBeGreaterThanOrEqual(24)
        expect(box.height).toBeGreaterThanOrEqual(44)

        await axe(page, `admin login (${theme}, ${width}px)`)
      })
    }

    test(`forgot password: brand and axe, ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 })
      await open(page, LOGIN, theme)
      await page.getByRole('link', { name: 'Forgot your password?' }).click()
      await expect(page.locator('html')).toHaveAttribute('data-acme-auth', 'forgot-password')
      await expect(page.getByRole('heading', { level: 1 })).toHaveAttribute('data-acme-eyebrow', 'Account recovery')
      await expect(page.getByRole('button', { name: 'Send reset link' })).toBeVisible()
      await axe(page, `admin forgot password (${theme})`)
    })
  }

  test('French copy follows the interface language', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('strapi-admin-language', 'fr'))
    await page.setViewportSize({ width: 1440, height: 900 })
    await open(page, LOGIN)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bienvenue sur Acme')
    await expect(page.getByRole('heading', { level: 1 })).toHaveAttribute('data-acme-eyebrow', 'Bon retour')
    await expect(page.locator('[data-acme-auth-panel]')).toContainText('accueil chaleureux.')
    await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible()
  })

  test('signs in with a password and leaves the sign-in design behind', async ({ page }) => {
    await open(page, LOGIN)
    await page.getByLabel('Email').fill(STRAPI_ADMIN.email)
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(STRAPI_ADMIN.password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.waitForURL((url) => !url.pathname.includes('/auth/'))
    await expect(page.getByRole('navigation').first()).toBeVisible()
    // Out of the auth screens: no attributes, no panel, Strapi's own layout.
    await expect(page.locator('html')).not.toHaveAttribute('data-acme-auth', /.*/)
    await expect(page.locator('[data-acme-auth-panel]')).toHaveCount(0)
  })

  test('a wrong password shows the error and stays on the form', async ({ page }) => {
    await open(page, LOGIN)
    await page.getByLabel('Email').fill(STRAPI_ADMIN.email)
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill('not-the-password-1A')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.locator('#global-form-error')).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-acme-auth', 'login')
  })

  test('the admin API sign-in the e2e helpers use still answers', async ({ request }) => {
    const res = await request.post(`${STRAPI_URL}/admin/login`, { data: STRAPI_ADMIN })
    expect(res.status()).toBe(200)
    expect((await res.json()).data?.token).toBeTruthy()
  })
})
