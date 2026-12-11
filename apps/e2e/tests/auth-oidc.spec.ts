import { expect, test, type Page } from '@playwright/test'

import { expectAccountPage } from './helpers/auth'
import { PASSWORD, unique, uniqueEmail } from './helpers/data'
import { linkFromMail } from './helpers/mailpit'

/*
 * "Continue with Microsoft / Google" against the mock-oidc service
 * (apps/e2e/mock-oidc: discovery, JWKS, PKCE-checking token endpoint, a
 * consent page this test fills in). The whole round trip runs in the
 * browser: site → provider → the site's callback route → return page.
 */

interface Consent {
  sub: string
  email?: string
  givenName?: string
  familyName?: string
  verified?: boolean
}

/** At the mock provider's page: who signs in (or Cancel). */
async function consent(page: Page, provider: 'microsoft' | 'google', who: Consent | 'cancel') {
  await expect(page.getByRole('heading', { name: `Mock ${provider} sign-in` })).toBeVisible()
  if (who === 'cancel') {
    await page.getByRole('button', { name: 'Cancel' }).click()
    return
  }
  await page.getByRole('textbox', { name: 'Subject' }).fill(who.sub)
  if (who.email) await page.getByRole('textbox', { name: 'Email' }).fill(who.email)
  if (who.givenName) await page.getByRole('textbox', { name: 'Given name' }).fill(who.givenName)
  if (who.familyName) await page.getByRole('textbox', { name: 'Family name' }).fill(who.familyName)
  if (who.verified === false) await page.getByRole('checkbox', { name: 'Email verified' }).uncheck()
  await page.getByRole('button', { name: 'Sign in' }).click()
}

const signInMethods = (page: Page) => page.locator('#sign-in-methods')

test('new account with Google: complete the profile, then signed in where it started', async ({ page }) => {
  const email = uniqueEmail('google')
  await page.goto('/auth/sign-up?nextUrl=%2Faccount')
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await consent(page, 'google', { sub: unique('g'), email, givenName: 'Grace', familyName: 'Hopper' })

  // A new account: the complete-profile flow first, prefilled from the provider.
  // The provider gave the name, so the flow opens on the first step not answered yet (Work).
  await expect(page).toHaveURL(/\/account\/complete-profile/)
  await expect(page.getByRole('heading', { name: 'Work', level: 2 })).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('heading', { name: 'Preferences', level: 2 })).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('heading', { name: 'Review', level: 2 })).toBeVisible()
  // The name from the provider, saved on the account.
  await expect(page.getByRole('main').getByText('Grace', { exact: false }).first()).toBeVisible()
  await expect(page.getByRole('main').getByText('Hopper', { exact: false }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Finish' }).click()

  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByText('Your profile is complete')).toBeVisible()
  await expect(signInMethods(page).getByText('Google', { exact: true })).toBeVisible()
  await expect(signInMethods(page).getByText(email)).toBeVisible()
})

test('Microsoft with the email of an existing account links to it, then unlinks', async ({ page }) => {
  // An existing password account, confirmed.
  const email = uniqueEmail('ms')
  await page.goto('/auth/sign-up')
  await page.waitForLoadState('networkidle')
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill(unique('user'))
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
  await page.locator('input[name="password"]').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('status').filter({ hasText: `we sent a confirmation link to ${email}` })).toBeVisible()
  const confirmed = await fetch(await linkFromMail(email, /email-confirmation\?confirmation=/), { redirect: 'manual' })
  expect([200, 301, 302, 303, 307]).toContain(confirmed.status)

  // Microsoft vouches for the address (xms_edov): the same account, now with Microsoft.
  await page.goto('/auth/sign-in?nextUrl=%2Faccount')
  await page.getByRole('button', { name: 'Continue with Microsoft' }).click()
  await consent(page, 'microsoft', { sub: unique('m'), email })
  await expectAccountPage(page, email)
  const methods = signInMethods(page)
  await expect(methods.getByText('Microsoft', { exact: true })).toBeVisible()

  // Unlink: the password is still a way in.
  await methods.getByRole('button', { name: 'Remove Microsoft from your sign-in methods' }).click()
  await expect(methods.getByText('Microsoft', { exact: true })).toHaveCount(0)
  await expect(methods.getByRole('button', { name: 'Link Microsoft' })).toBeVisible()

  // And link it back from the account page (same-site form POST).
  await methods.getByRole('button', { name: 'Link Microsoft' }).click()
  await consent(page, 'microsoft', { sub: unique('m'), email: 'other-address@example.org', verified: false })
  await expect(page).toHaveURL(/\/account$/)
  await expect(signInMethods(page).getByText('Microsoft', { exact: true })).toBeVisible()
})

test('error states: cancelled, email not verified', async ({ page }) => {
  await page.goto('/auth/sign-in')
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await consent(page, 'google', 'cancel')
  await expect(page).toHaveURL(/\/auth\/callback\/google\?error=cancelled/)
  await expect(page.getByText('The sign-in with Google was cancelled')).toBeVisible()
  await page.getByRole('link', { name: 'Back to sign in' }).click()
  await expect(page).toHaveURL(/\/auth\/sign-in/)

  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await consent(page, 'google', { sub: unique('g'), email: uniqueEmail('unverified'), verified: false })
  await expect(page.getByText('Your Google account has no verified email address')).toBeVisible()
})
