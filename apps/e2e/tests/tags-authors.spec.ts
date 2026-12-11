import { expect, test } from '@playwright/test'

/*
 * Tags and authors (seeded in apps/strapi/data/en.json, fr.json and
 * articles.json): an article's byline links to its author's page, which
 * lists the article; a tag's page lists its articles, in French too (with
 * the French tag slug).
 */

test("an article's byline links to the author's page, which lists the article", async ({ page }) => {
  await page.goto('/articles/designing-for-calm')
  const title = 'Designing for calm: notes from our product team'
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()

  const header = page.locator('article header')
  await header.getByRole('link', { name: 'Lucas Ferreira' }).click()
  await expect(page).toHaveURL(/\/authors\/lucas-ferreira$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Lucas Ferreira' })).toBeVisible()
  await expect(page.getByText('Product Designer')).toBeVisible()

  const articles = page.getByRole('region', { name: 'Articles by Lucas Ferreira' })
  await expect(articles.getByRole('link', { name: title })).toBeVisible()
  await expect(articles.getByRole('link', { name: 'Introducing scheduled publishing' })).toBeVisible()

  // Structured data: the author's profile.
  const profile = await page.locator('script[type="application/ld+json"]').evaluateAll((scripts) =>
    scripts.map((s) => JSON.parse(s.textContent ?? '{}')).find((data) => data['@type'] === 'ProfilePage'),
  )
  expect(profile?.mainEntity).toMatchObject({ '@type': 'Person', name: 'Lucas Ferreira', jobTitle: 'Product Designer' })
})

test('a tag page lists the tagged articles, in French with the French slug', async ({ page }) => {
  const response = await page.goto('/fr/tags/planification')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1, name: /Planification/ })).toBeVisible()
  const main = page.getByRole('main').last()
  await expect(main.getByRole('link', { name: 'Comment nous planifions dans une équipe à distance' })).toBeVisible()
  await expect(main.getByRole('link', { name: 'Chez Larkspur Studio : un outil au lieu de cinq' })).toBeVisible()
  await expect(main.getByRole('link', { name: /Concevoir pour le calme/ })).toHaveCount(0)

  // The English slug in French redirects to the French one.
  await page.goto('/fr/tags/planning')
  await expect(page).toHaveURL(/\/fr\/tags\/planification$/)

  // A tag chip on an article opens its page.
  await page.goto('/fr/articles/planifier-en-equipe-a-distance')
  await page.locator('article header').getByRole('link', { name: 'Travail à distance' }).click()
  await expect(page).toHaveURL(/\/fr\/tags\/travail-a-distance$/)
  await expect(page.getByRole('main').last().getByRole('link', { name: 'Comment nous planifions dans une équipe à distance' })).toBeVisible()
})
