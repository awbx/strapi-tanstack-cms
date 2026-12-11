import { expect, test, type Page } from '@playwright/test'

/*
 * The site's own words (apps/client src/lib/i18n): on a French page the
 * header, footer, search dialog, forms and their validation messages are
 * French, server-rendered and hydrated without a mismatch. The auth pages
 * have no locale in their URL: reached from a French page, they are French
 * too, and stay so on a reload (the cms_locale cookie).
 */

// Signed out, the session query answers 401/403 by design (see content.spec.ts).
const EXPECTED = [/^Failed to load resource: the server responded with a status of 40[13] .*\/api\/strapi\/(users|auth)\/me(\?|\)|$)/]

/** Console errors and uncaught exceptions (hydration mismatches among them). */
function collectErrors(page: Page) {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    const text = `${message.text()} (${message.location().url})`
    if (!EXPECTED.some((pattern) => pattern.test(text))) errors.push(text)
  })
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  return errors
}

test.beforeEach(async ({ context }) => {
  // The consent answer (playwright.config.ts) stays; no remembered language.
  const cookies = await context.cookies()
  await context.clearCookies()
  await context.addCookies(cookies.filter((cookie) => cookie.name !== 'cms_locale'))
})

test('a French page speaks French: header, footer, search dialog and a form', async ({ page }) => {
  const errors = collectErrors(page)
  const response = await page.goto('/fr')
  // Server-rendered in French, not swapped in after hydration.
  const html = await response!.text()
  expect(html).toContain('Navigation principale')
  expect(html).toContain('Tous droits réservés')
  await page.waitForLoadState('networkidle')

  const header = page.getByRole('banner')
  await expect(header.getByRole('navigation', { name: 'Navigation principale' })).toBeVisible()
  await expect(header.getByRole('button', { name: 'Langue : Français' })).toBeVisible()
  await expect(header.getByRole('button', { name: 'Rechercher' }).first()).toBeVisible()
  await expect(header.getByRole('link', { name: 'Se connecter' })).toBeVisible()

  const footer = page.getByRole('contentinfo')
  await expect(footer).toContainText(/© \d{4} Tous droits réservés\./)
  await expect(footer.getByRole('button', { name: 'Paramètres des cookies' })).toBeVisible()

  // The footer's newsletter form: French labels, and zod's message in French.
  const email = footer.getByRole('textbox', { name: /Adresse e-mail/ })
  await email.fill('pas-une-adresse')
  await footer.getByRole('button', { name: "S'inscrire" }).click()
  await expect(footer.getByText('Saisissez une adresse e-mail valide, comme nom@exemple.com')).toBeVisible()
  await expect(email).toHaveAttribute('aria-invalid', 'true')

  // The search dialog.
  await page.keyboard.press('ControlOrMeta+k')
  const dialog = page.getByRole('dialog', { name: 'Rechercher sur le site' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('combobox')).toHaveAttribute('placeholder', 'Rechercher des pages, articles et événements')
  await expect(dialog.getByText('Tapez pour rechercher des pages, articles et événements.')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  expect(errors).toEqual([])
})

test('the sign-in page, reached from a French page, is French, and stays so on a reload', async ({ page, context }) => {
  const errors = collectErrors(page)
  await page.goto('/fr')
  await page.waitForLoadState('networkidle')
  await page.getByRole('banner').getByRole('link', { name: 'Se connecter' }).click()

  await expect(page).toHaveURL(/\/auth\/sign-in/)
  await expect(page.getByRole('heading', { level: 1, name: 'Se connecter' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  expect((await context.cookies()).find((cookie) => cookie.name === 'cms_locale')?.value).toBe('fr')

  // Validation in French, before anything is sent.
  const main = page.getByRole('main')
  await main.getByRole('textbox', { name: 'E-mail' }).fill('pas-une-adresse')
  await main.getByRole('button', { name: 'Se connecter' }).click()
  await expect(main.getByText('Saisissez une adresse e-mail valide, comme nom@exemple.com')).toBeVisible()

  // A reload renders French on the server too (the cookie), with no hydration mismatch.
  const reloaded = await page.reload()
  expect(await reloaded!.text()).toContain('<html lang="fr"')
  await expect(page.getByRole('heading', { level: 1, name: 'Se connecter' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Créer un compte' })).toBeVisible()
  await page.waitForLoadState('networkidle')

  expect(errors).toEqual([])
})

test('an English page stays English', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('banner').getByRole('navigation', { name: 'Main navigation' })).toBeVisible()
  await expect(page.getByRole('contentinfo')).toContainText(/All rights reserved\./)
  await page.goto('/auth/sign-in')
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
})
