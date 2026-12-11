import { expect, test } from '@playwright/test'

import { signInWithPhone, skipCompleteProfile } from './helpers/auth'
import { uniqueEmail } from './helpers/data'
import { staffComment, transitionRequest } from './helpers/strapi'

/*
 * The example workflow (FEATURES.workflowExample, on in the E2E stack): a
 * user files a request through the stepper, staff move it through the admin
 * API, and the request's page follows over Server-Sent Events, without a
 * reload. Remove with the example (`pnpm workflow-example:remove`).
 */
const nextYear = `${new Date().getFullYear() + 1}-06-15`

test('file a request, follow staff decisions live, resubmit after changes', async ({ page }) => {
  // Signed out: sign in first, then back here. Hydrated before the tabs are used (slow dev servers).
  await page.goto('/requests', { waitUntil: 'networkidle' })
  await signInWithPhone(page)
  // A new account is asked to complete its profile first: skip it.
  await expect(page).toHaveURL((url) => url.pathname === '/account/complete-profile' && url.searchParams.get('nextUrl') === '/requests')
  await skipCompleteProfile(page)
  await expect(page).toHaveURL(/\/requests$/)
  await expect(page.getByRole('heading', { name: 'No requests yet' })).toBeVisible()
  await page.getByRole('link', { name: 'File a request' }).first().click()

  // Kind
  await expect(page.getByText('What do you need?')).toBeVisible()
  await page.getByText('Book a meeting room').click()
  await page.getByLabel('Title').fill('Quarterly planning')
  await page.getByRole('button', { name: 'Next' }).click()

  // Details: saved as a draft, its id in the URL.
  await expect(page.getByText('The details')).toBeVisible()
  await expect(page).toHaveURL(/[?&]id=[a-z0-9]{24}/)
  await expect(page).toHaveURL(/[?&]step=details/)
  await page.getByLabel('Needed on').fill(nextYear)
  await page.getByLabel('Site').selectOption({ label: 'Headquarters' })
  await page.getByLabel('Location').selectOption({ label: 'Atlas meeting room · up to 8' })
  await page.getByRole('button', { name: 'Next' }).click()

  // Contact; a reload resumes the saved draft at this step.
  await expect(page.getByText('Who to contact')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Who to contact')).toBeVisible()
  await page.getByLabel('Name').fill('Ada Lovelace')
  await page.getByRole('main').getByLabel('Email').fill(uniqueEmail('wf'))
  await page.getByRole('button', { name: 'Next' }).click()

  // Review, then submit.
  await expect(page.getByText('Review and submit')).toBeVisible()
  await expect(page.getByText('Atlas meeting room, Headquarters')).toBeVisible()
  await page.getByRole('button', { name: 'Submit request' }).click()

  await expect(page).toHaveURL(/\/requests\/[a-z0-9]{24}$/)
  const documentId = page.url().split('/').pop()!
  await expect(page.getByRole('heading', { name: 'Quarterly planning', level: 1 })).toBeVisible()
  const status = page.getByTestId('request-status')
  await expect(status).toHaveText('Submitted')
  await expect(page.getByText('Live', { exact: true })).toBeVisible()

  // Staff decisions arrive without a reload.
  await transitionRequest(documentId, 'in_review')
  await expect(status).toHaveText('In review')
  await expect(page.getByTestId('status-announcement')).toHaveText('Status changed to In review.')

  await staffComment(documentId, 'Which floor suits you best?')
  await expect(page.getByText('Which floor suits you best?')).toBeVisible()

  await transitionRequest(documentId, 'changes_requested', 'Please pick a larger room.')
  await expect(status).toHaveText('Changes requested')
  await expect(page.getByTestId('staff-note')).toHaveText('Please pick a larger room.')
  // Refetched with it: the history and who reviews it.
  await expect(page.getByRole('list', { name: 'Status history' })).toContainText('Changes requested')
  await expect(page.getByText('E2E Admin').first()).toBeVisible()

  // Edit and resubmit.
  await page.getByRole('link', { name: 'Edit and resubmit' }).click()
  await expect(page.getByText('Review and submit')).toBeVisible()
  await page.getByRole('button', { name: 'Edit details' }).click()
  await page.getByLabel('Location').selectOption({ label: 'Board room · up to 16' })
  await page.getByRole('button', { name: 'Save and review' }).click()
  await expect(page.getByText('Board room, Headquarters')).toBeVisible()
  await page.getByRole('button', { name: 'Resubmit' }).click()
  await expect(page).toHaveURL(new RegExp(`/requests/${documentId}$`))
  await expect(status).toHaveText('Submitted')

  await transitionRequest(documentId, 'in_review')
  await transitionRequest(documentId, 'approved')
  await expect(status).toHaveText('Approved')

  // The list shows it with its status.
  await page.getByRole('link', { name: 'All requests' }).click()
  await expect(page.getByRole('link', { name: /Quarterly planning/ })).toContainText('Approved')
})
