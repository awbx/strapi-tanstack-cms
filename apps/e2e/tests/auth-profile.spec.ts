import { expect, test } from '@playwright/test'

import { PASSWORD, unique, uniqueEmail } from './helpers/data'
import { openMagicLink, skipCompleteProfile } from './helpers/auth'
import { linkFromMail } from './helpers/mailpit'

/**
 * The complete-profile page with `nextUrl`, decoded: the redirect sends
 * `?nextUrl=%2Faccount`, and once the stepper adds its own search params the
 * router writes it back as `?nextUrl=/account&step=…`.
 */
const completeProfile = (nextUrl: string) => (url: URL) =>
  url.pathname === '/account/complete-profile' && url.searchParams.get('nextUrl') === nextUrl

test('sign-up, then complete the profile step by step, and land on the account page', async ({ page }) => {
  const email = uniqueEmail('profile')
  const username = unique('user')

  await page.goto('/auth/sign-up')
  await page.waitForLoadState('networkidle')
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill(username)
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
  await page.locator('input[name="password"]').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('status').filter({ hasText: `we sent a confirmation link to ${email}` })).toBeVisible()

  const link = await linkFromMail(email, /email-confirmation\?confirmation=/)
  const confirmed = await fetch(link, { redirect: 'manual' })
  expect([200, 301, 302, 303, 307]).toContain(confirmed.status)

  // First sign-in: sent to complete the profile, the account page kept as nextUrl.
  await page.goto('/auth/sign-in')
  await page.waitForLoadState('networkidle')
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
  await page.locator('input[name="password"]').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(completeProfile('/account'))
  const steps = page.getByRole('navigation', { name: 'Profile steps' }).filter({ visible: true })

  // 1. About you: required fields first.
  await expect(page.getByRole('heading', { name: 'About you', level: 2 })).toBeVisible()
  await expect(steps.locator('[aria-current="step"]')).toContainText('About you')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('Enter your first name')).toBeVisible()
  await page.getByRole('textbox', { name: 'First name' }).fill('Ada')
  await page.getByRole('textbox', { name: 'Last name' }).fill('Lovelace')
  await page.getByRole('button', { name: 'Next' }).click()

  // 2. Work (optional), then a reload: the saved answers and the position survive.
  const work = page.getByRole('heading', { name: 'Work', level: 2 })
  await expect(work).toBeVisible()
  await expect(work).toBeFocused()
  await page.getByRole('textbox', { name: 'Job title' }).fill('Analyst')
  await page.getByRole('textbox', { name: 'Company' }).fill('Acme')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('heading', { name: 'Preferences', level: 2 })).toBeVisible()
  await expect(page).toHaveURL(/[?&]step=preferences/)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Preferences', level: 2 })).toBeVisible()

  // The work step, reloaded: its saved answers are in the server-rendered HTML (Strapi is the draft).
  const workUrl = page.url().replace('step=preferences', 'step=work')
  const html = await (await page.request.get(workUrl)).text()
  expect(html).toContain('>Work</h2>')
  expect(html).toMatch(/name="jobTitle" value="Analyst"/)
  expect(html).toMatch(/name="company" value="Acme"/)
  await page.goto(workUrl)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Work', level: 2 })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Job title' })).toHaveValue('Analyst')
  await expect(page.getByRole('textbox', { name: 'Company' })).toHaveValue('Acme')
  // Back on the saved preferences step through the sidebar.
  // (Retried: until the page hydrates the click does nothing.)
  await expect(async () => {
    await steps.getByRole('button', { name: /Preferences/ }).click()
    await expect(page.getByRole('heading', { name: 'Preferences', level: 2 })).toBeVisible({ timeout: 1_000 })
  }).toPass()

  // 3. Preferences.
  await page.getByRole('button', { name: 'Technology' }).click()
  await page.getByRole('switch', { name: 'Newsletter' }).click()
  await page.getByRole('button', { name: 'Next' }).click()

  // 4. Review, then Finish.
  await expect(page.getByRole('heading', { name: 'Review', level: 2 })).toBeVisible()
  await expect(page.getByText('Ada Lovelace')).toBeVisible()
  await expect(page.getByText('Analyst at Acme')).toBeVisible()
  await page.getByRole('button', { name: 'Finish' }).click()

  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByText('Your profile is complete')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Account', level: 1 })).toBeVisible()
  await expect(page.getByTestId('complete-profile-card')).toHaveCount(0)
  await expect(page.getByText('Ada Lovelace').first()).toBeVisible()

  // Complete: no more prompts, even in a new browser session.
  await page.context().clearCookies({ name: 'cms_profile_skip' })
  await page.goto('/account')
  await expect(page).toHaveURL(/\/account$/)
})

test('"Skip for now" goes on, and the account page offers to finish later', async ({ page }) => {
  const email = uniqueEmail('skip')
  await page.goto('/auth/sign-in?method=magic-link&nextUrl=%2Farticles')
  await page.waitForLoadState('networkidle')
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
  await expect(page.getByRole('status').filter({ hasText: `If ${email} can sign in, a link is on its way` })).toBeVisible()
  await openMagicLink(page, await linkFromMail(email, /\/auth\/magic-link\?token=/))

  await expect(page).toHaveURL(completeProfile('/articles'))
  await skipCompleteProfile(page)
  await expect(page).toHaveURL(/\/articles$/)

  // Not asked again in this browser session.
  await page.goto('/account')
  await expect(page).toHaveURL(/\/account$/)
  const card = page.getByTestId('complete-profile-card')
  await expect(card).toContainText('0 of 3 parts')
  await card.getByRole('link', { name: 'Start' }).click()
  await expect(page.getByRole('heading', { name: 'About you', level: 2 })).toBeVisible()
})
