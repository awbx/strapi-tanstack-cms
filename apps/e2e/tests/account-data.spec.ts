import { readFile } from 'node:fs/promises'

import { expect, test } from '@playwright/test'

import { expectAccountPage } from './helpers/auth'
import { PASSWORD, unique, uniqueEmail } from './helpers/data'
import { linkFromMail } from './helpers/mailpit'

/*
 * "Your data" (README "Personal data"): a new account downloads its data,
 * then deletes itself; its password no longer signs in.
 */
test('sign up, download my data, delete my account, sign-in fails', async ({ page }) => {
  const email = uniqueEmail('gdpr')
  const username = unique('gdpr')

  await page.goto('/auth/sign-up')
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill(username)
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
  await page.locator('input[name="password"]').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('status').filter({ hasText: `we sent a confirmation link to ${email}` })).toBeVisible()
  const link = await linkFromMail(email, /email-confirmation\?confirmation=/)
  const confirmed = await fetch(link, { redirect: 'manual' })
  expect([200, 301, 302, 303, 307]).toContain(confirmed.status)

  await page.goto('/auth/sign-in')
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
  await page.locator('input[name="password"]').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expectAccountPage(page, email)

  const section = page.locator('#your-data')
  await expect(section.getByRole('heading', { name: 'Your data' })).toBeVisible()

  // The export: a JSON file about this account, without secrets.
  const [download] = await Promise.all([page.waitForEvent('download'), section.getByRole('button', { name: 'Download my data' }).click()])
  expect(download.suggestedFilename()).toMatch(/^my-data-\d{4}-\d{2}-\d{2}\.json$/)
  const text = await readFile((await download.path())!, 'utf8')
  const exported = JSON.parse(text)
  expect(exported.format).toBe('cms-personal-data/1')
  expect(exported.data.account.user.email).toBe(email)
  expect(exported.data.account.user.username).toBe(username)
  expect(text).not.toContain('"password"')
  expect(text).not.toContain(PASSWORD)

  // Just signed in: the confirmation is open, no password asked again.
  await section.getByRole('button', { name: 'Delete my account' }).click()
  const dialog = page.getByTestId('delete-account-dialog')
  await expect(dialog.getByRole('heading', { name: 'Delete your account?' })).toBeVisible()
  const remove = dialog.getByRole('button', { name: 'Delete my account' })
  await expect(remove).toBeDisabled()
  await dialog.getByRole('checkbox').click()
  await remove.click()

  await expect(page).toHaveURL(/\/auth\/account-deleted$/)
  await expect(page.getByRole('heading', { name: 'Your account is deleted', level: 1 })).toBeVisible()

  // Signed out: the account page sends to sign-in, and the password is refused.
  await page.goto('/account')
  await expect(page).toHaveURL(/\/auth\/sign-in/)
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
  await page.locator('input[name="password"]').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Wrong email or password.')).toBeVisible()
  await expect(page).toHaveURL(/\/auth\/sign-in/)
})
