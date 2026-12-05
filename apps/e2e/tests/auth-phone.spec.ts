import { test } from '@playwright/test'

import { expectAccountPage, signInWithPhone } from './helpers/auth'

test('phone OTP sign-in with the code from the dev route', async ({ page }) => {
  await page.goto('/auth/sign-in')
  const phoneNumber = await signInWithPhone(page)
  await expectAccountPage(page, phoneNumber)
})
