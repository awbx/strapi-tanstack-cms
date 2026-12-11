import { expect, test, type Page } from '@playwright/test'

import { setSharedSectionTitle } from './helpers/strapi'

/*
 * Shared sections (apps/strapi/src/utils/shared-sections.ts): the seeded
 * call to action (data/shared-sections.json) is placed on the home and
 * pricing pages, in English and French. Edited and published once through
 * the admin API, it changes on both pages (Strapi purges the client's cache
 * on publish).
 */
const NAME = 'Call to action: Ready when your team is'
const TITLE = { en: 'Ready when your team is', fr: 'Prêts quand votre équipe l’est' }
const PAGES = { en: ['/', '/pricing'], fr: ['/fr', '/fr/pricing'] }

const heading = (page: Page, name: string) => page.getByRole('main').getByRole('heading', { name, exact: true })

test.describe.configure({ mode: 'serial' })

test('the seeded shared call to action appears on both pages, in each language', async ({ page }) => {
  for (const locale of ['en', 'fr'] as const) {
    for (const path of PAGES[locale]) {
      const response = await page.goto(path)
      expect(response?.status(), path).toBe(200)
      await expect(heading(page, TITLE[locale]), path).toBeVisible()
      await expect(page.getByRole('main').getByRole('link', { name: locale === 'en' ? 'Talk to us' : 'Nous contacter' }).last(), path).toBeVisible()
    }
  }
})

test('editing it once changes both pages', async ({ page }) => {
  const edited = `Ready when you are (e2e ${Date.now()})`
  const previous = await setSharedSectionTitle(NAME, 'en', edited)
  try {
    for (const path of PAGES.en) {
      await expect
        .poll(
          async () => {
            await page.goto(path)
            return heading(page, edited).count()
          },
          { message: `${path} shows the edited call to action` },
        )
        .toBe(1)
      await expect(heading(page, TITLE.en)).toHaveCount(0)
    }
    // The French version is its own: unchanged.
    await page.goto('/fr/pricing')
    await expect(heading(page, TITLE.fr)).toBeVisible()
  } finally {
    await setSharedSectionTitle(NAME, 'en', previous || TITLE.en)
  }
})
