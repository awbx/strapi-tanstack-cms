import { expect, test, type Page } from '@playwright/test'

/*
 * Seeded content (apps/strapi/src/bootstrap.ts) renders on the server, the
 * page hydrates, and the navbar's links then navigate on the client: a value
 * set on `window` survives them (a full page load would drop it). No console
 * errors anywhere, which also catches hydration mismatches.
 */
// A visitor whose locale and time zone differ from the server's: anything
// rendered with the runtime's defaults would not hydrate.
test.use({ locale: 'fr-FR', timezoneId: 'Asia/Tokyo' })

const ARTICLE = { slug: 'remote-first-planning', title: 'How we run planning in a remote-first team' }
const EVENT = { slug: 'spring-meetup-lisbon-2027', title: 'Acme Spring Meetup: Lisbon' }

/*
 * Signed out, the session query (`GET /api/strapi/auth/me`) answers 401/403
 * by design, and Chromium logs every failed request as a console error.
 */
const EXPECTED = [/^Failed to load resource: the server responded with a status of 40[13] .*\/api\/strapi\/(users|auth)\/me(\?|\)|$)/]

function collectErrors(page: Page) {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    const text = `${message.text()} (${message.location().url})`
    if (!EXPECTED.some((pattern) => pattern.test(text))) errors.push(`console: ${text}`)
  })
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  return errors
}

const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main navigation' })

async function markDocument(page: Page) {
  await page.evaluate(() => ((window as unknown as { __e2eDocument: boolean }).__e2eDocument = true))
}
const sameDocument = (page: Page) => page.evaluate(() => (window as unknown as { __e2eDocument?: boolean }).__e2eDocument === true)

test('home, an article and an event render; client-side navigation between them', async ({ page }) => {
  const errors = collectErrors(page)

  const home = await page.goto('/')
  expect(home?.status()).toBe(200)
  await expect(mainNav(page).getByRole('link', { name: 'Articles' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await markDocument(page)

  // Client-side: navbar (router links) to the article list.
  await mainNav(page).getByRole('link', { name: 'Articles' }).click()
  await expect(page).toHaveURL(/\/articles$/)
  await expect(page.getByRole('link', { name: ARTICLE.title })).toBeVisible()
  expect(await sameDocument(page)).toBe(true)

  // The article, server-rendered.
  await page.getByRole('link', { name: ARTICLE.title }).click()
  await expect(page).toHaveURL(new RegExp(`/articles/${ARTICLE.slug}$`))
  await expect(page.getByRole('heading', { name: ARTICLE.title, level: 1 })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await markDocument(page)

  // Client-side again: to the events, then the event.
  await mainNav(page).getByRole('link', { name: 'Events' }).click()
  await expect(page).toHaveURL(/\/events$/)
  await expect(page.getByRole('link', { name: EVENT.title })).toBeVisible()
  expect(await sameDocument(page)).toBe(true)

  await page.getByRole('link', { name: EVENT.title }).click()
  await expect(page).toHaveURL(new RegExp(`/events/${EVENT.slug}$`))
  await expect(page.getByRole('heading', { name: EVENT.title, level: 1 })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await markDocument(page)

  // And home, without a reload.
  await mainNav(page).getByRole('link', { name: 'Home' }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(await sameDocument(page)).toBe(true)
  await page.waitForLoadState('networkidle')

  expect(errors).toEqual([])
})

test('an article and an event load directly (server-rendered) without errors', async ({ page }) => {
  const errors = collectErrors(page)
  for (const [path, title] of [
    [`/articles/${ARTICLE.slug}`, ARTICLE.title],
    [`/events/${EVENT.slug}`, EVENT.title],
  ]) {
    const response = await page.goto(path)
    expect(response?.status()).toBe(200)
    // In the server's HTML, before any script runs.
    expect(await response!.text()).toContain(title)
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
    await page.waitForLoadState('networkidle')
  }
  expect(errors).toEqual([])
})

test('an article ends with related articles: the editor’s picks first, server-rendered', async ({ page }) => {
  const errors = collectErrors(page)
  const response = await page.goto(`/articles/${ARTICLE.slug}`)
  expect(await response!.text()).toContain('Related articles')
  const related = page.getByRole('region', { name: 'Related articles' })
  await expect(related).toBeVisible()
  // The seeded picks (data/articles.json), then one automatic suggestion
  // (the cards' titles; each card also links its tags and authors).
  const links = related.getByRole('heading', { level: 3 }).getByRole('link')
  await expect(links).toHaveCount(3)
  await expect(links.first()).toHaveAttribute('href', '/articles/autumn-meetups-highlights')
  await expect(links.nth(1)).toHaveAttribute('href', '/articles/designing-for-calm')
  // Client-side to a pick, which has its own (automatic) related articles.
  await links.first().click()
  await expect(page).toHaveURL(/\/articles\/autumn-meetups-highlights$/)
  await expect(page.getByRole('region', { name: 'Related articles' }).getByRole('heading', { level: 3 }).getByRole('link')).toHaveCount(3)
  await page.waitForLoadState('networkidle')
  expect(errors).toEqual([])
})
