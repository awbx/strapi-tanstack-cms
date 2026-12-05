import { expect, test } from '@playwright/test'

import { expectAccountPage, signInWithPhone } from './helpers/auth'

test('a _protected page sends visitors to sign in, then back with nextUrl', async ({ page }) => {
  await page.goto('/account?from=e2e')
  await expect(page).toHaveURL(/\/auth\/sign-in\?/)
  const nextUrl = new URL(page.url()).searchParams.get('nextUrl')
  expect(nextUrl).toBe('/account?from=e2e')
  await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible()

  const phoneNumber = await signInWithPhone(page)
  await expectAccountPage(page, phoneNumber)
  expect(new URL(page.url()).pathname).toBe('/account')
  expect(new URL(page.url()).searchParams.get('from')).toBe('e2e')
})

test('signed in, the sign-in page goes straight on to nextUrl', async ({ page }) => {
  await page.goto('/auth/sign-in')
  const phoneNumber = await signInWithPhone(page)
  await expectAccountPage(page, phoneNumber)

  await page.goto('/auth/sign-in?nextUrl=%2Faccount%3Fagain%3D1')
  await expect(page).toHaveURL(/\/account\?again=1$/)
})
