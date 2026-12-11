import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

import { expectAccountPage, signInWithPhone } from './helpers/auth'
import { ensureRedirect } from './helpers/strapi'

/*
 * Accessibility baseline (WCAG 2.2 AA): axe-core scans the key pages, in the
 * light and the dark theme, and the test fails on any serious or critical
 * violation. Moderate and minor ones are listed in the test's annotations
 * (the HTML report) without failing it.
 *
 * Rules switched off, and why:
 * - none. Add one here with its reason (and an issue) only when a finding is a
 *   false positive that cannot be fixed in the markup.
 *
 * Keyboard and motion checks follow: the skip link, the dialogs' focus, the
 * announcement bar under prefers-reduced-motion, and form errors.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']
const DISABLED_RULES: string[] = []

const ARTICLE = '/articles/remote-first-planning'
const EVENT = '/events/spring-meetup-lisbon-2027'

type Theme = 'light' | 'dark'

/**
 * The visitor's stored choice (the theme switch's localStorage `cms_theme`),
 * with the OS set to the other scheme: the site's own head script and theme
 * store must put the theme on <html> (theme.spec.ts drives the switch).
 */
async function useStoredTheme(page: Page, theme: Theme) {
  await page.emulateMedia({ colorScheme: theme === 'dark' ? 'light' : 'dark' })
  await page.addInitScript((value) => localStorage.setItem('cms_theme', value), theme)
}

async function gotoInTheme(page: Page, path: string, theme: Theme) {
  await useStoredTheme(page, theme)
  await page.goto(path)
  expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(theme === 'dark')
}

/** Hydrated, and no transition or one-off animation half-way (axe would read mid-fade colours). */
async function settle(page: Page) {
  await page.waitForLoadState('networkidle')
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  )
}

/** `within`: a CSS selector to scan only (an open modal: the page behind it is inert and scanned on its own). */
async function scan(page: Page, name: string, within?: string) {
  await settle(page)
  let builder = new AxeBuilder({ page }).withTags(TAGS).disableRules(DISABLED_RULES)
  if (within) builder = builder.include(within)
  const results = await builder.analyze()
  const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  for (const v of results.violations.filter((v) => !blocking.includes(v))) {
    const description = `${name}: ${v.id} (${v.nodes.length}) ${v.help}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`
    test.info().annotations.push({ type: `axe ${v.impact}`, description })
    console.log(`axe ${v.impact}: ${description}`)
  }
  const report = blocking.map(
    (v) => `${v.impact} ${v.id}: ${v.help}\n${v.nodes.map((n) => `  ${n.target.join(' ')}\n    ${n.failureSummary?.replace(/\n/g, '\n    ')}`).join('\n')}`,
  )
  expect(report, `${name}: serious or critical axe violations`).toEqual([])
}

const PAGES: [name: string, path: string][] = [
  ['home', '/'],
  ['home (fr)', '/fr'],
  ['articles', '/articles'],
  ['an article', ARTICLE],
  ['events', '/events'],
  ['an event', EVENT],
  ['search results', '/search?q=planning'],
  ['sign in', '/auth/sign-in'],
  ['sign up', '/auth/sign-up'],
  ['not found', '/this-page-does-not-exist'],
  ['a form (steps)', '/forms/quote-request'],
  ['a form (uploads)', '/forms/job-application'],
  ['a page with a form section', '/about'],
]

for (const theme of ['light', 'dark'] as const) {
  test.describe(`axe, ${theme} theme`, () => {
    for (const [name, path] of PAGES) {
      test(name, async ({ page }) => {
        await gotoInTheme(page, path, theme)
        await scan(page, `${name} (${theme})`)
      })
    }

    test('the "gone" page', async ({ page }) => {
      await ensureRedirect({ from: '/e2e-gone', type: 'gone_410' })
      await expect.poll(async () => (await page.request.get('/e2e-gone', { maxRedirects: 0 })).status()).toBe(410)
      await gotoInTheme(page, '/e2e-gone', theme)
      await scan(page, `gone page (${theme})`)
    })

    test('account', async ({ page }) => {
      await gotoInTheme(page, '/auth/sign-in', theme)
      await expectAccountPage(page, await signInWithPhone(page))
      await scan(page, `account (${theme})`)
    })

    test('cookie banner', async ({ page }) => {
      await page.context().clearCookies()
      await gotoInTheme(page, '/', theme)
      await expect(page.getByTestId('consent-banner')).toBeVisible()
      await scan(page, `cookie banner (${theme})`)
    })

    test('theme menu', async ({ page }) => {
      await gotoInTheme(page, '/', theme)
      await settle(page)
      await page.getByRole('banner').getByRole('button', { name: /^Theme:/ }).click()
      await expect(page.getByRole('menu')).toBeVisible()
      await scan(page, `theme menu (${theme})`, '[role="menu"]')
    })

    test('cookie settings dialog', async ({ page }) => {
      await gotoInTheme(page, '/', theme)
      await settle(page)
      await page.getByRole('contentinfo').getByTestId('cookie-settings').click()
      await expect(page.getByTestId('consent-dialog')).toBeVisible()
      await scan(page, `cookie dialog (${theme})`, '[role="dialog"]')
    })

    test('search dialog', async ({ page }) => {
      await gotoInTheme(page, '/', theme)
      await settle(page)
      await page.getByRole('banner').getByRole('button', { name: 'Search' }).first().click()
      const dialog = page.getByRole('dialog', { name: 'Search the site' })
      await dialog.getByRole('combobox').fill('planning')
      // Results, or the error state when the search service is down: the dialog either way.
      await expect(dialog.getByRole('status')).not.toHaveText(/^$|Searching/)
      await scan(page, `search dialog (${theme})`, '[role="dialog"]')
    })
  })
}

test.describe('keyboard', () => {
  test('the skip link is the first stop and moves focus to the main content', async ({ page }) => {
    await page.goto(ARTICLE)
    await settle(page)
    await page.keyboard.press('Tab')
    const skip = page.getByRole('link', { name: 'Skip to content' })
    await expect(skip).toBeFocused()
    await expect(skip).toBeInViewport()
    await page.keyboard.press('Enter')
    await expect(page.locator('main#main-content')).toBeFocused()
    // The next Tab goes on from the content, not back to the header.
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => !!document.activeElement?.closest('main'))).toBe(true)

    await page.goto('/fr')
    await settle(page)
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Aller au contenu' })).toBeFocused()
  })

  test('one main, one banner, one contentinfo; navigation landmarks have distinct names', async ({ page }) => {
    await page.goto('/')
    await settle(page)
    await expect(page.getByRole('main')).toHaveCount(1)
    await expect(page.getByRole('banner')).toHaveCount(1)
    await expect(page.getByRole('contentinfo')).toHaveCount(1)
    const names = await page.getByRole('navigation').evaluateAll((navs) =>
      navs.map((nav) => nav.getAttribute('aria-label') ?? nav.getAttribute('aria-labelledby') ?? ''),
    )
    expect(names.every(Boolean)).toBe(true)
    expect(new Set(names).size).toBe(names.length)
  })

  test('the search dialog traps focus and gives it back to its button', async ({ page }) => {
    await page.goto('/')
    await settle(page)
    const button = page.getByRole('banner').getByRole('button', { name: 'Search' }).first()
    await button.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Search the site' })
    await expect(dialog.getByRole('combobox')).toBeFocused()
    for (let i = 0; i < 4; i += 1) {
      await page.keyboard.press('Tab')
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(button).toBeFocused()
  })

  test('the cookie dialog opens from the keyboard and gives focus back', async ({ page }) => {
    await page.goto('/')
    await settle(page)
    const opener = page.getByRole('contentinfo').getByTestId('cookie-settings')
    await opener.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByTestId('consent-dialog')
    await expect(dialog).toBeVisible()
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(opener).toBeFocused()
  })

  test('the language switch works with the keyboard', async ({ page }) => {
    await page.goto('/')
    await settle(page)
    const trigger = page.getByRole('banner').getByRole('button', { name: /^Language:/ })
    await trigger.focus()
    await page.keyboard.press('Enter')
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitem').first()).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test('the mobile menu traps focus and closes with Escape', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto('/')
    await settle(page)
    const open = page.getByRole('button', { name: 'Open menu' })
    await open.focus()
    await page.keyboard.press('Enter')
    const sheet = page.getByRole('dialog')
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole('navigation', { name: 'Mobile navigation' })).toBeVisible()
    expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true)
    await scan(page, 'mobile menu', '[role="dialog"]')
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await expect(open).toBeFocused()
  })

  test('a form sent with errors focuses the first invalid field, described by its error', async ({ page }) => {
    await page.goto('/auth/sign-in')
    await settle(page)
    const form = page.getByRole('main').locator('form').first()
    await form.getByRole('button', { name: /sign in|continue/i }).first().click()
    const focused = page.locator(':focus')
    await expect(focused).toHaveAttribute('aria-invalid', 'true')
    // Every id it points at is on the page, and one of them is the error.
    const ids = ((await focused.getAttribute('aria-describedby')) ?? '').split(/\s+/).filter(Boolean)
    expect(ids.length).toBeGreaterThan(0)
    const texts: string[] = []
    for (const id of ids) {
      const target = page.locator(`[id="${id}"]`)
      await expect(target).toHaveCount(1)
      texts.push((await target.textContent()) ?? '')
    }
    expect(texts.join(' ').trim()).not.toBe('')
  })
})

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('the top loader and the announcement bar do not move', async ({ page }) => {
    await page.goto('/')
    await settle(page)
    // No infinite animation runs anywhere on the page (the ticker becomes a stepper).
    const running = await page.evaluate(() =>
      document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations === Infinity).length,
    )
    expect(running).toBe(0)
    // Several announcements: one at a time, with previous and next, and no pause button (nothing moves).
    const region = page.getByRole('region', { name: 'Announcements' })
    if ((await region.count()) && (await region.locator('li').count()) > 1) {
      await expect(region.getByRole('button', { name: 'Next announcement' })).toBeVisible()
      await expect(region.getByRole('button', { name: 'Pause announcements' })).toBeHidden()
    }
    // The top loader jumps instead of gliding: no transition on its bar.
    const bar = page.locator('[role="progressbar"][aria-label="Loading page"] > div').first()
    await expect(bar).toHaveCount(1)
    const duration = await bar.evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration))
    expect(duration).toBeLessThan(0.01)
  })
})

test('the announcement ticker can be paused', async ({ page }) => {
  await page.goto('/')
  await settle(page)
  const region = page.getByRole('region', { name: 'Announcements' })
  test.skip((await region.count()) === 0, 'no announcements in this database')
  const pause = region.getByRole('button', { name: 'Pause announcements' })
  test.skip((await pause.count()) === 0, 'the announcements fit: nothing moves')
  await expect(pause).toHaveAttribute('aria-pressed', 'false')
  await pause.click()
  await expect(pause).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.move(0, 400) // hovering pauses it too: away from the bar
  const state = await region.evaluate((el) => el.querySelector<HTMLElement>('.animate-marquee')?.getAnimations()[0]?.playState)
  expect(state).toBe('paused')
})
