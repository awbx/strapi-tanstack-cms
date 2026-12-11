import { expect, test, type Page } from '@playwright/test'

import { expectAccountPage, openMagicLink } from './helpers/auth'
import { uniqueEmail } from './helpers/data'
import { linkFromMail } from './helpers/mailpit'

async function askForLink(page: Page, email: string) {
  await page.goto('/auth/sign-in?method=magic-link')
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click()
  // The form's one status region (not the announcement bar's): exactly one holds the message.
  await expect(page.getByRole('status').filter({ hasText: `If ${email} can sign in, a link is on its way` })).toBeVisible()
  return linkFromMail(email, /\/auth\/magic-link\?token=/)
}

test('magic link sign-in with the link from Mailpit', async ({ page }) => {
  const email = uniqueEmail('magic')
  const link = await askForLink(page, email)

  // Opening the link alone signs nobody in (login CSRF): it takes a click.
  await page.goto(link)
  await expect(page.getByRole('main').getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/auth\/magic-link/)
  await openMagicLink(page, link)
  await expectAccountPage(page, email)

  // Single use: the same link again is refused.
  const other = await page.context().browser()!.newContext()
  const replay = await other.newPage()
  await replay.goto(link)
  await expect(async () => {
    await replay.getByRole('main').getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(replay.getByText('This link is invalid or has expired')).toBeVisible({ timeout: 1_000 })
  }).toPass()
  await other.close()
})

test("a crafted 'add email' link with someone else's sign-in token does not change the account", async ({ page, browser }) => {
  const victim = uniqueEmail('victim')
  await openMagicLink(page, await askForLink(page, victim))
  await expectAccountPage(page, victim)

  // The attacker asks for a sign-in link to their own address, then dresses it up as an "add email" link.
  const attackerContext = await browser.newContext()
  const attacker = uniqueEmail('attacker')
  const crafted = new URL(await askForLink(await attackerContext.newPage(), attacker))
  await attackerContext.close()
  crafted.searchParams.set('callbackURL', '/account?link=email')

  await page.goto(crafted.toString())
  await expect(page.getByRole('heading', { name: 'Add this email address to your account?' })).toBeVisible()
  await expect(async () => {
    await page.getByRole('main').getByRole('button', { name: 'Add email', exact: true }).click()
    await expect(page.getByText('This link is invalid or has expired')).toBeVisible({ timeout: 1_000 })
  }).toPass()

  await page.goto('/account')
  await expect(page.getByText(victim).first()).toBeVisible()
  await expect(page.getByText(attacker)).toHaveCount(0)
})
