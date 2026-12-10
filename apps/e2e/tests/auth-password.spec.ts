import { expect, test } from '@playwright/test'

import { expectAccountPage } from './helpers/auth'
import { PASSWORD, unique, uniqueEmail } from './helpers/data'
import { linkFromMail } from './helpers/mailpit'

test('password sign-up, email confirmation from Mailpit, sign-in, account', async ({ page }) => {
  const email = uniqueEmail('password')
  const username = unique('user')

  await page.goto('/auth/sign-up')
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill(username)
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
  await page.locator('input[name="password"]').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  // The form's one status region (not the announcement bar's): exactly one holds the message.
  await expect(page.getByRole('status').filter({ hasText: `we sent a confirmation link to ${email}` })).toBeVisible()

  // Not confirmed yet: refused.
  await page.goto('/auth/sign-in')
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
  await page.locator('input[name="password"]').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Confirm your email address first')).toBeVisible()
  await expect(page).toHaveURL(/\/auth\/sign-in/)

  // The link in the confirmation email (users-permissions, on Strapi).
  const link = await linkFromMail(email, /email-confirmation\?confirmation=/)
  const confirmed = await fetch(link, { redirect: 'manual' })
  expect([200, 301, 302, 303, 307]).toContain(confirmed.status)

  await page.getByRole('button', { name: 'Sign in' }).click()
  await expectAccountPage(page, email)
  await expect(page.getByText(`Signed in as ${username}`)).toBeVisible()

  // The session survives a full reload (httpOnly cookies, read by the server).
  await page.reload()
  await expectAccountPage(page, email)
})
