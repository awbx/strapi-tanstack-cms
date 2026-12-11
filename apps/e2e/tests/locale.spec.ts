import { expect, test, type Page } from '@playwright/test'

/*
 * The language switch, on the seeded French content (apps/strapi
 * data/fr.json, articles.fr.json): the default locale (English) has bare
 * URLs, French is under /fr. Switching keeps the page: an article goes to its
 * French version, whose slug differs.
 */
const ARTICLE = {
  en: { path: '/articles/remote-first-planning', title: 'How we run planning in a remote-first team' },
  fr: { path: '/fr/articles/planifier-en-equipe-a-distance', title: 'Comment nous planifions dans une équipe à distance' },
}

// Signed out, the session query answers 401/403 by design (see content.spec.ts).
const EXPECTED = [/^Failed to load resource: the server responded with a status of 40[13] .*\/api\/strapi\/(users|auth)\/me(\?|\)|$)/]

/** Console errors and uncaught exceptions (hydration mismatches among them). */
function collectErrors(page: Page) {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    const text = `${message.text()} (${message.location().url})`
    // The 404 below is expected.
    if (!EXPECTED.some((pattern) => pattern.test(text)) && !text.includes('status of 404')) errors.push(text)
  })
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  return errors
}

// "Language: English", "Langue : Français" (the header speaks the page's language).
const languageButton = (page: Page) => page.getByRole('banner').getByRole('button', { name: /^(Language|Langue) ?:/ })

async function switchTo(page: Page, language: 'Français' | 'English') {
  await languageButton(page).click()
  await page.getByRole('menuitem', { name: language }).click()
}

test.beforeEach(async ({ context }) => {
  await context.clearCookies()
})

test('switching to French and back, on the home page and on an article', async ({ page, context }) => {
  const errors = collectErrors(page)
  // Home: English, unprefixed.
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(languageButton(page)).toHaveAccessibleName('Language: English')
  await page.waitForLoadState('networkidle')

  await switchTo(page, 'Français')
  await expect(page).toHaveURL(/\/fr$/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(page.getByRole('heading', { level: 1, name: 'Le logiciel qui fait avancer votre équipe au même rythme' })).toBeVisible()
  // The menu is the French one, its links in French URLs; the header's own words are French too.
  await expect(languageButton(page)).toHaveAccessibleName('Langue : Français')
  await expect(page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Événements' })).toHaveAttribute('href', '/fr/events')
  // The choice is remembered: `/` now leads to the French home (server redirect).
  expect((await context.cookies()).find((c) => c.name === 'cms_locale')?.value).toBe('fr')
  const remembered = await page.goto('/')
  expect(remembered?.url()).toMatch(/\/fr$/)

  // An article, server-rendered in English, then switched: its French version (own slug).
  await page.goto(ARTICLE.en.path)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('link[rel="alternate"][hreflang="fr"]')).toHaveAttribute('href', new RegExp(`${ARTICLE.fr.path}$`))
  await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute('href', new RegExp(`${ARTICLE.en.path}$`))
  await page.waitForLoadState('networkidle')

  await switchTo(page, 'Français')
  await expect(page).toHaveURL(new RegExp(`${ARTICLE.fr.path}$`))
  await expect(page.getByRole('heading', { level: 1, name: ARTICLE.fr.title })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute('href', new RegExp(`${ARTICLE.en.path}$`))
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`${ARTICLE.fr.path}$`))

  // The French page, loaded directly, has the same language in its HTML.
  const direct = await page.goto(ARTICLE.fr.path)
  expect(direct?.status()).toBe(200)
  const html = await direct!.text()
  expect(html).toContain('<html lang="fr"')
  expect(html).toContain(ARTICLE.fr.title)
  await page.waitForLoadState('networkidle')

  // And back to English.
  await switchTo(page, 'English')
  await expect(page).toHaveURL(new RegExp(`${ARTICLE.en.path}$`))
  await expect(page.getByRole('heading', { level: 1, name: ARTICLE.en.title })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  expect((await context.cookies()).find((c) => c.name === 'cms_locale')?.value).toBe('en')
  expect(errors).toEqual([])
})

test("a French article's related articles are French ones, under the prefix", async ({ page }) => {
  const errors = collectErrors(page)
  await page.goto(ARTICLE.fr.path)
  // The cards' titles (each card also links its tags and authors).
  const links = page.getByRole('region', { name: 'Articles similaires' }).getByRole('heading', { level: 3 }).getByRole('link')
  await expect(links).toHaveCount(3)
  // No picks in French (the seed's are the English version's): the same
  // category's first, the French version of the case study.
  await expect(links.first()).toHaveAttribute('href', '/fr/articles/larkspur-studio-etude-de-cas')
  for (const href of await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')))) expect(href).toMatch(/^\/fr\/articles\//)
  expect(errors).toEqual([])
})

test('content missing in French shows the English version with a notice; unknown prefixes are 404', async ({ page }) => {
  const errors = collectErrors(page)
  const response = await page.goto('/fr/articles/introducing-scheduled-publishing')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('status').filter({ hasText: 'Cet article n’est pas encore disponible en Français' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Introducing scheduled publishing' })).toBeVisible()
  // Its related articles are English ones too, under the French prefix.
  const related = page.getByRole('region', { name: 'Articles similaires' })
  await expect(related).toHaveAttribute('lang', 'en')
  await expect(related.getByRole('heading', { level: 3 }).getByRole('link').first()).toHaveAttribute('href', /^\/fr\/articles\//)

  expect((await page.goto('/xx/about'))?.status()).toBe(404)
  // The default locale has no prefix.
  await page.goto('/en/about')
  await expect(page).toHaveURL(/\/about$/)
  expect(errors).toEqual([])
})
