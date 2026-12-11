import { expect, test, type Page } from '@playwright/test'

/*
 * Site search (FEATURES.search, on by default) over the seeded content: Strapi
 * indexes it into Meilisearch at boot (the index is empty), the client
 * searches with the search-only key. Indexing runs after Strapi is healthy,
 * so the first search waits for it.
 */
const ARTICLE = {
  en: { path: '/articles/remote-first-planning', title: 'How we run planning in a remote-first team' },
  fr: { path: '/fr/articles/planifier-en-equipe-a-distance', title: 'Comment nous planifions dans une équipe à distance' },
}

/** The results page for `q`, once the boot-time indexing has reached it. */
async function searchUntilFound(page: Page, path: string, title: string) {
  await expect(async () => {
    await page.goto(path)
    await expect(page.getByRole('main').getByRole('link', { name: title })).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 90_000 })
}

test('⌘K finds an article as you type and opens it', async ({ page }) => {
  await searchUntilFound(page, '/search?q=remote-first', ARTICLE.en.title)

  await page.goto('/')
  await page.keyboard.press('ControlOrMeta+k')
  const dialog = page.getByRole('dialog', { name: 'Search the site' })
  await expect(dialog).toBeVisible()
  const input = dialog.getByRole('combobox')
  await expect(input).toBeFocused()

  await input.fill('remote-first planing')
  const option = dialog.getByRole('option', { name: new RegExp(ARTICLE.en.title) }).first() // an event may mention it too
  await expect(option).toBeVisible()
  await expect(dialog.getByRole('option', { name: /See all results/ })).toBeVisible()

  // The first hit is active: Enter opens it.
  await expect(option).toHaveAttribute('aria-selected', 'true')
  await input.press('Enter')
  await expect(page).toHaveURL(ARTICLE.en.path)
  await expect(page.getByRole('heading', { level: 1, name: ARTICLE.en.title })).toBeVisible()
  await expect(dialog).toBeHidden()
})

test('"See all results" goes to the results page', async ({ page }) => {
  await searchUntilFound(page, '/search?q=planning', ARTICLE.en.title)
  await page.goto('/')
  await page.getByRole('banner').getByRole('button', { name: 'Search' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Search the site' })
  await dialog.getByRole('combobox').fill('planning')
  await dialog.getByRole('option', { name: /See all results for “planning”/ }).click()
  await expect(page).toHaveURL('/search?q=planning')
  await expect(page.getByRole('heading', { level: 1, name: 'Search' })).toBeVisible()
})

test('/search?q= shows results in the page’s language only', async ({ page }) => {
  await searchUntilFound(page, '/search?q=planning', ARTICLE.en.title)
  const main = page.getByRole('main')
  // Noindex, and every hit in English (no /fr/ links, no French title).
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
  await expect(main.getByRole('link', { name: ARTICLE.fr.title })).toHaveCount(0)
  for (const href of await main.locator('article a').evaluateAll((links) => links.map((a) => a.getAttribute('href')))) {
    expect(href?.startsWith('/fr')).toBe(false)
  }
  await expect(main.getByRole('navigation', { name: 'Result types' }).getByRole('link', { name: /^Articles\s*\d+$/ })).toBeVisible()

  await searchUntilFound(page, '/fr/search?q=planifions', ARTICLE.fr.title)
  await expect(main.getByRole('link', { name: ARTICLE.en.title })).toHaveCount(0)
  await expect(main.getByRole('link', { name: ARTICLE.fr.title })).toHaveAttribute('href', ARTICLE.fr.path)

  // Nothing matches: the no-results state, not an error.
  await page.goto('/search?q=zzqxjv')
  await expect(main.getByRole('heading', { name: 'No results for “zzqxjv”' })).toBeVisible()
})
