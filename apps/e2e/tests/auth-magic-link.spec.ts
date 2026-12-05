import { expect, test } from '@playwright/test'

import { expectAccountPage } from './helpers/auth'
import { uniqueEmail } from './helpers/data'
import { linkFromMail } from './helpers/mailpit'

test('magic link sign-in with the link from Mailpit', async ({ page }) => {
  const email = uniqueEmail('magic')

  await page.goto('/auth/sign-in?method=magic-link')
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
  await expect(page.getByRole('status')).toContainText(`If ${email} can sign in, a link is on its way`)

  const link = await linkFromMail(email, /\/auth\/magic-link\?token=/)
  await page.goto(link)
  await expectAccountPage(page, email)

  // Single use: the same link again is refused.
  const other = await page.context().browser()!.newContext()
  const replay = await other.newPage()
  await replay.goto(link)
  await expect(replay.getByText('This link is invalid or has expired')).toBeVisible()
  await other.close()
})
