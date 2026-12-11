import { expect, test } from '@playwright/test'

import { unique, uniqueEmail } from './helpers/data'
import { mailTo } from './helpers/mailpit'
import { saveInAdmin } from './helpers/strapi'

/*
 * The seeded contact page (apps/strapi/data/en.json) has a contact-form
 * section. Strapi stores the message and emails the team (CONTACT_TO_EMAIL in
 * docker-compose.e2e.yml), which Mailpit catches.
 */
const TEAM = 'team@example.com'

test('the contact form validates, sends, and the team gets the message', async ({ page }) => {
  const email = uniqueEmail('contact')
  const subject = unique('Contact E2E ')
  const message = `Hello from the end-to-end tests (${subject}). We would like a demo.`

  await page.goto('/contact')
  const form = page.getByRole('form', { name: 'Send us a message' })
  await expect(form).toBeVisible()

  // The shared rules run in the browser first.
  await form.getByRole('button', { name: 'Send message' }).click()
  await expect(form.getByText('Please enter your name')).toBeVisible()
  await expect(form.getByText('Please accept that we store your message to answer it')).toBeVisible()

  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('Ada Lovelace')
  await form.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
  await form.getByRole('textbox', { name: 'Subject', exact: true }).fill(subject)
  await form.getByRole('textbox', { name: 'Message', exact: true }).fill(message)
  await form.getByRole('checkbox', { name: /I agree/ }).check()
  // Under 3 seconds from the form appearing, Strapi files the message as spam.
  await page.waitForTimeout(3_500)
  await form.getByRole('button', { name: 'Send message' }).click()

  await expect(page.getByRole('heading', { name: 'Message sent' })).toBeFocused()
  await expect(page.getByRole('status').filter({ hasText: 'Thank you, your message is on its way.' })).toBeVisible()

  const mail = await mailTo(TEAM, subject)
  expect(mail.Text).toContain(message)
  expect(mail.ReplyTo.map((entry) => entry.Address)).toEqual([email])

  // The team marks it answered in the admin (`status` is reserved in Strapi 5: the attribute is `inboxStatus`).
  const saved = await saveInAdmin('api::contact-message.contact-message', { subject }, { inboxStatus: 'answered' })
  expect(saved.inboxStatus).toBe('answered')
})
