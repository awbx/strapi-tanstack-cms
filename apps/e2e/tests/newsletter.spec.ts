import { expect, test } from '@playwright/test'

import { uniqueEmail } from './helpers/data'
import { CLIENT_URL } from './helpers/env'
import { headersOf, mailTo } from './helpers/mailpit'
import { saveInAdmin } from './helpers/strapi'

/** The site's origin as a literal inside a RegExp (the links in the email start with it: CLIENT_URL). */
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

/*
 * The newsletter's double opt-in end to end: the footer form (Global footer,
 * seeded on), the confirmation email in Mailpit with its RFC 8058 headers,
 * the confirm link and its button, then the unsubscribe link and its button.
 */
test('subscribe from the footer, confirm by email, unsubscribe with one click', async ({ page }) => {
  const email = uniqueEmail('newsletter')

  await page.goto('/')
  const footer = page.getByRole('contentinfo')
  const form = footer.getByRole('form', { name: 'Get the monthly notes' })
  await expect(form).toBeVisible()
  // Enabled once hydrated: typing before that would be lost.
  await expect(form.getByRole('button', { name: 'Subscribe' })).toBeEnabled()
  await form.getByRole('textbox', { name: 'Email address' }).fill(email)
  // Under 2 seconds from the form appearing, Strapi drops the sign-up as a bot's.
  await page.waitForTimeout(2_500)
  await form.getByRole('button', { name: 'Subscribe' }).click()
  await expect(footer.getByRole('status')).toContainText('check your inbox')

  const mail = await mailTo(email, 'Confirm your newsletter subscription')
  const headers = await headersOf(mail)
  expect(headers['List-Unsubscribe-Post']).toEqual(['List-Unsubscribe=One-Click'])
  expect(headers['List-Unsubscribe']?.[0]).toMatch(new RegExp(`^<${escape(CLIENT_URL)}/api/newsletter/unsubscribe\\?token=u\\.`))

  const confirm = new RegExp(`${escape(CLIENT_URL)}/newsletter/confirm\\?token=[^\\s"<>]+`).exec(mail.Text)?.[0]
  expect(confirm).toBeTruthy()
  await page.goto(confirm!)
  // Opening the link confirms nothing (mail scanners open links): the button does.
  await expect(page.getByRole('heading', { level: 1, name: 'Confirm your subscription' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirm my subscription' })).toBeEnabled()
  await page.getByRole('button', { name: 'Confirm my subscription' }).click()
  await expect(page).toHaveURL(/\/newsletter\/confirmed$/)
  await expect(page.getByRole('heading', { level: 1, name: 'You are subscribed' })).toBeVisible()
  await expect(page.locator('meta[name="robots"][content="noindex"]').first()).toBeAttached()

  const unsubscribe = new RegExp(`${escape(CLIENT_URL)}/newsletter/unsubscribe\\?token=[^\\s"<>]+`).exec(mail.Text)?.[0]
  expect(unsubscribe).toBeTruthy()
  await page.goto(unsubscribe!)
  // Opening the link changes nothing: the button does.
  await expect(page.getByRole('heading', { level: 1, name: 'Unsubscribe from the newsletter?' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Unsubscribe' })).toBeEnabled()
  await page.getByRole('button', { name: 'Unsubscribe' }).click()
  await expect(page).toHaveURL(/\/newsletter\/unsubscribed$/)
  await expect(page.getByRole('heading', { level: 1, name: 'You are unsubscribed' })).toBeVisible()

  // An editor can still save the subscriber in the admin (`status` is reserved in Strapi 5: the attribute is `subscriptionStatus`).
  const saved = await saveInAdmin('api::newsletter-subscriber.newsletter-subscriber', { email }, { subscriptionStatus: 'subscribed' })
  expect(saved.subscriptionStatus).toBe('subscribed')
})

test('a broken confirmation link lands on the error page', async ({ page }) => {
  await page.goto('/newsletter/confirm?token=c.nobody.1.forged-signature-here')
  await page.getByRole('button', { name: 'Confirm my subscription' }).click()
  await expect(page).toHaveURL(/\/newsletter\/error\?reason=invalid$/)
  await expect(page.getByRole('heading', { level: 1, name: 'This link does not work' })).toBeVisible()
})
