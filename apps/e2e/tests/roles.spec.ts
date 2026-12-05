import { expect, test } from '@playwright/test'

import { expectAccountPage, signInWithPhone } from './helpers/auth'
import { setUserRole } from './helpers/strapi'

/*
 * Access control (@cms/shared/auth-access): `<Can>` on the account page for
 * the UI, `plugin::auth-extras.can` on Strapi for the decision. The guarded
 * route is GET /api/e2e/review-queue (`can(leadSubmission, review)`), mounted
 * only in the E2E stack (apps/strapi/src/e2e.ts), reached through the BFF.
 */
const REVIEW_QUEUE = '/api/strapi/e2e/review-queue'

test('anonymous visitors are refused by the can policy', async ({ request }) => {
  expect((await request.get(REVIEW_QUEUE)).status()).toBe(401)
})

test('members see no reviewer UI and get 403; reviewers see it and get 200', async ({ page }) => {
  await page.goto('/auth/sign-in')
  const phoneNumber = await signInWithPhone(page)
  await expectAccountPage(page, phoneNumber)

  // New accounts get the default role, `member`.
  await expect(page.getByTestId('account-role')).toHaveText('Member')
  await expect(page.getByText('Your role cannot review lead submissions.')).toBeVisible()
  await expect(page.getByText('You can review lead submissions.')).toHaveCount(0)
  expect((await page.request.get(REVIEW_QUEUE)).status()).toBe(403)

  // An editor makes them a reviewer in the admin panel.
  const me = await page.request.get('/api/strapi/users/me')
  expect(me.status()).toBe(200)
  const { email } = (await me.json()) as { email: string }
  await setUserRole(email, 'reviewer')

  await page.reload()
  await expect(page.getByTestId('account-role')).toHaveText('Reviewer')
  await expect(page.getByText('You can review lead submissions.')).toBeVisible()
  await expect(page.getByText('Your role cannot review lead submissions.')).toHaveCount(0)
  const allowed = await page.request.get(REVIEW_QUEUE)
  expect(allowed.status()).toBe(200)
  expect(await allowed.json()).toEqual({ data: [] })
})
