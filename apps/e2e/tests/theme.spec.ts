import { expect, test, type Page } from '@playwright/test'

/*
 * The theme switch (apps/client lib/theme): Light, Dark or System, System by
 * default. The server HTML is the same for every theme (the page cache keeps
 * one copy); an inline head script puts `class="dark"` on <html> before the
 * first paint, from localStorage `cms_theme` or prefers-color-scheme.
 */

const KEY = 'cms_theme'

// Signed out, the session query answers 401/403 by design (see content.spec.ts).
const EXPECTED = [/status of 40[13] .*\/api\/strapi\/(users|auth)\/me/]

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

const themeButton = (page: Page) => page.getByRole('banner').getByRole('button', { name: /^(Theme|Thème) ?:/ })
const isDark = (page: Page) => page.evaluate(() => document.documentElement.classList.contains('dark'))
const stored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), KEY)

/** Opens the navbar's theme menu. Server-rendered: until the page hydrates a click does nothing, so retry. */
async function openMenu(page: Page) {
  const menu = page.getByRole('menu')
  await expect(async () => {
    if (!(await menu.isVisible())) await themeButton(page).click()
    await expect(menu).toBeVisible({ timeout: 1_000 })
  }).toPass()
  return menu
}

async function choose(page: Page, label: string) {
  await (await openMenu(page)).getByRole('menuitemradio', { name: label }).click()
  await expect(page.getByRole('menu')).toBeHidden()
}

/**
 * The class on <html> when the parser reached <body>: before any bundle has
 * run or React has hydrated, i.e. what the first paint shows.
 */
async function recordFirstPaint(page: Page) {
  await page.addInitScript(() => {
    const record = () => {
      const w = window as unknown as { __themeAtBody?: { dark: boolean; scheme: string } }
      if (w.__themeAtBody || !document.body) return false
      w.__themeAtBody = { dark: document.documentElement.classList.contains('dark'), scheme: document.documentElement.style.colorScheme }
      return true
    }
    if (!record()) {
      const observer = new MutationObserver(() => record() && observer.disconnect())
      observer.observe(document, { childList: true, subtree: true })
    }
  })
}
const firstPaint = (page: Page) => page.evaluate(() => (window as unknown as { __themeAtBody?: { dark: boolean; scheme: string } }).__themeAtBody)

test.describe('the theme follows the system by default', () => {
  test.use({ colorScheme: 'dark' })

  test('dark OS: dark from the first paint, nothing stored, the switch on System', async ({ page }) => {
    const errors = collectErrors(page)
    await recordFirstPaint(page)
    await page.goto('/')
    expect(await firstPaint(page)).toEqual({ dark: true, scheme: 'dark' })
    await expect(themeButton(page)).toHaveAccessibleName('Theme: System')
    expect(await stored(page)).toBeNull()
    // The OS turns light: the page follows at once.
    await page.emulateMedia({ colorScheme: 'light' })
    await expect.poll(() => isDark(page)).toBe(false)
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(() => isDark(page)).toBe(true)
    expect(errors).toEqual([])
  })

  test('the server HTML does not depend on the theme (one cached copy)', async ({ page }) => {
    const html = await (await page.request.get('/')).text()
    expect(html).not.toMatch(/<html[^>]*class=/)
    expect(html).toContain(`localStorage.getItem("${KEY}")`)
    expect(html).toMatch(/<meta name="theme-color" media="\(prefers-color-scheme: dark\)"/)
    expect(html).toMatch(/<meta name="color-scheme" content="light dark"/)
  })
})

test.describe('an explicit choice', () => {
  test.use({ colorScheme: 'dark' })

  test('Light persists across a reload with no flash; System clears it', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/')
    await choose(page, 'Light')
    expect(await isDark(page)).toBe(false)
    expect(await stored(page)).toBe('light')
    await expect(themeButton(page)).toHaveAccessibleName('Theme: Light')
    // The browser UI too: the dark-OS meta now carries the light colour.
    await expect(page.locator('meta[name="theme-color"][media*="dark"]')).toHaveAttribute('content', '#fcfaf6')

    // Reloaded: light before the body is parsed, though the OS is dark.
    await recordFirstPaint(page)
    await page.reload()
    expect(await firstPaint(page)).toEqual({ dark: false, scheme: 'light' })
    await expect(themeButton(page)).toHaveAccessibleName('Theme: Light')
    expect(await isDark(page)).toBe(false)

    // Without the app's JavaScript at all: the head script alone.
    await page.route(/\.m?js(\?|$)/, (route) => route.abort())
    await page.reload()
    expect(await firstPaint(page)).toEqual({ dark: false, scheme: 'light' })
    await page.unroute(/\.m?js(\?|$)/)
    // The aborted bundles above are reported as failed loads: not errors of the page.
    errors.length = 0

    await page.reload()
    await choose(page, 'System')
    expect(await stored(page)).toBeNull()
    expect(await isDark(page)).toBe(true)
    expect(errors).toEqual([])
  })

  test('another tab follows the choice', async ({ page, context }) => {
    await page.goto('/')
    const other = await context.newPage()
    await other.goto('/articles')
    // Hydrated (its store listens for other tabs) once its menu opens.
    await openMenu(other)
    await other.keyboard.press('Escape')
    await expect(themeButton(other)).toHaveAccessibleName('Theme: System')
    await choose(page, 'Light')
    await expect.poll(() => isDark(other)).toBe(false)
    await expect(themeButton(other)).toHaveAccessibleName('Theme: Light')
    await choose(page, 'Dark')
    await expect.poll(() => isDark(other)).toBe(true)
    await other.close()
  })

  test('the header shows the logo drawn for dark backgrounds', async ({ page }) => {
    await page.goto('/')
    await choose(page, 'Dark')
    const logos = page.getByRole('banner').getByRole('link', { name: 'Home' }).first().locator('img')
    test.skip((await logos.count()) < 2, 'no dark logo in this database: the light one is shown as a silhouette')
    const visible = logos.filter({ visible: true })
    await expect(visible).toHaveCount(1)
    await expect(visible).toHaveAttribute('src', /logo_dark/)
    await choose(page, 'Light')
    await expect(visible).toHaveAttribute('src', /logo_(?!dark)/)
  })
})

test('the switch speaks French, and the mobile menu has it as a radio group', async ({ page }) => {
  await page.goto('/fr')
  await expect(themeButton(page)).toHaveAccessibleName('Thème : Système')
  await expect((await openMenu(page)).getByRole('menuitemradio')).toHaveText(['Clair', 'Sombre', 'Système'])
  await page.keyboard.press('Escape')

  await page.setViewportSize({ width: 390, height: 800 })
  const group = page.getByRole('dialog').getByRole('radiogroup', { name: 'Thème' })
  await page.getByRole('button', { name: 'Ouvrir le menu' }).click()
  await expect(group.getByRole('radio', { name: 'Système' })).toBeChecked()
  // Keyboard: focus the checked option, arrows move and choose.
  await group.getByRole('radio', { name: 'Système' }).focus()
  await page.keyboard.press('ArrowLeft')
  await expect(group.getByRole('radio', { name: 'Sombre' })).toBeChecked()
  expect(await isDark(page)).toBe(true)
  expect(await stored(page)).toBe('dark')
})
