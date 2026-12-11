import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { expect, test, type Locator, type Page } from '@playwright/test'

import { CLIENT_URL, STRAPI_ADMIN, STRAPI_URL } from './helpers/env'

/*
 * The form builder in the admin (apps/strapi/src/plugins/forms/admin):
 * sign in, build a small form (a yes/no question, a phone field shown only
 * when the answer is yes, a SIRET field with a pattern and its own error
 * message), undo / redo, reload mid-edit (the draft comes back), publish
 * it, submit it on the site (the custom message for a wrong SIRET) and
 * through the public API, find the submission in the table, export CSV.
 *
 * FORMS_ADMIN_SHOTS=<dir> also saves screenshots of each screen there.
 */
const SHOTS = process.env.FORMS_ADMIN_SHOTS

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true })
}

/** Registers the first admin of a fresh database (the account the API helpers use too). */
async function ensureAdmin(page: Page) {
  const init = await page.request.get(`${STRAPI_URL}/admin/init`)
  if ((await init.json()).data?.hasAdmin) return
  const res = await page.request.post(`${STRAPI_URL}/admin/register-admin`, {
    data: { firstname: 'E2E', lastname: 'Admin', email: STRAPI_ADMIN.email, password: STRAPI_ADMIN.password },
  })
  expect(res.ok()).toBe(true)
}

async function signIn(page: Page) {
  await page.goto(`${STRAPI_URL}/admin/auth/login`)
  await page.getByLabel('Email').fill(STRAPI_ADMIN.email)
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(STRAPI_ADMIN.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.waitForURL((url) => !url.pathname.includes('/auth/'))
}

async function pick(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

/** Tomorrow at 10:00 in the scheduling time pickers (the design system's DateTimePicker). */
async function schedulePick(page: Page, scope: Locator) {
  const tomorrow = new Date(Date.now() + 86_400_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  const date = scope.getByRole('combobox', { name: 'Date' })
  await date.fill(`${pad(tomorrow.getMonth() + 1)}/${pad(tomorrow.getDate())}/${tomorrow.getFullYear()}`)
  await date.press('Enter')
  await scope.getByRole('combobox', { name: 'Time' }).click()
  await page.getByRole('option', { name: '10:00', exact: true }).click()
}

test('build a form with a condition, publish, submit, see it in the table, export CSV', async ({ page }) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 1600, height: 1000 })
  await ensureAdmin(page)
  await signIn(page)

  // A new form.
  const stamp = Date.now().toString(36)
  const name = `E2E builder ${stamp}`
  const slug = `e2e-builder-${stamp}`
  await page.goto(`${STRAPI_URL}/admin/plugins/forms`)
  await expect(page.getByRole('heading', { name: 'Forms', level: 1 })).toBeVisible()
  await shot(page, '01-forms-list')
  // "Create new form" opens a modal: the name, then the address it makes.
  await page.getByRole('button', { name: 'Create new form' }).first().click()
  await page.getByTestId('new-form-name').fill(name)
  await expect(page.getByTestId('new-form-slug')).toHaveValue(slug)
  await page.getByTestId('new-form-create').click()
  await page.waitForURL(/\/admin\/plugins\/forms\/forms\/\d+/)
  const formId = /forms\/(\d+)/.exec(page.url())![1]

  // Field 1: yes / no, named `callback`.
  await page.getByTestId('palette-yesNo').click()
  const props = page.getByTestId('field-properties')
  await expect(props).toBeVisible()
  await props.getByLabel('Label', { exact: true }).fill('Need a callback?')
  await props.getByLabel('Field name').fill('callback')
  await props.getByLabel('Field name').press('Tab')
  await expect(page.getByTestId('row-callback')).toBeVisible()

  // Field 2: phone number, shown only when the answer is yes.
  await page.getByTestId('palette-shortText').click()
  await props.getByLabel('Label', { exact: true }).fill('Phone number')
  await props.getByLabel('Field name').fill('phone')
  await props.getByLabel('Field name').press('Tab')
  await expect(page.getByTestId('row-phone')).toBeVisible()
  const panel = page.getByTestId('properties-panel')
  await panel.getByRole('tab', { name: 'Conditions' }).click()
  await pick(page, 'Visibility', 'Shown only when…')
  await panel.getByRole('group', { name: 'Condition', exact: true }).getByRole('button', { name: 'Add a condition' }).click()
  await expect(page.getByTestId('row-phone')).toContainText('conditional')

  // Undo and redo the condition.
  await page.getByTestId('undo').click()
  await expect(page.getByTestId('row-phone')).not.toContainText('conditional')
  await page.getByTestId('redo').click()
  await expect(page.getByTestId('row-phone')).toContainText('conditional')
  await expect(page.getByTestId('save-state')).toHaveText('All changes saved', { timeout: 20_000 })
  await shot(page, '02-builder')

  // Field 3: a SIRET number, checked with a pattern preset and its own message.
  await page.getByTestId('palette-shortText').click()
  await panel.getByRole('tab', { name: 'Basic' }).click()
  await props.getByLabel('Label', { exact: true }).fill('SIRET')
  await props.getByLabel('Field name').fill('siret')
  await props.getByLabel('Field name').press('Tab')
  await expect(page.getByTestId('row-siret')).toBeVisible()
  await panel.getByRole('tab', { name: 'Validation' }).click()
  await pick(page, 'Preset', 'SIRET number (14 digits)')
  const tester = panel.getByTestId('pattern-test')
  await tester.fill('123')
  await expect(panel.getByTestId('pattern-result')).toContainText('Does not match')
  await tester.fill('73282932000074')
  await expect(panel.getByTestId('pattern-result')).toContainText('Matches')
  await panel.getByLabel('Message when the pattern does not match').fill('Enter a valid SIRET number')
  await shot(page, '02b-validation')

  // Reload before the autosave: the draft of this tab comes back (then saves).
  page.on('dialog', (dialog) => void (dialog.type() === 'beforeunload' ? dialog.accept() : dialog.dismiss()))
  await panel.getByRole('tab', { name: 'Basic' }).click()
  await props.getByLabel('Label', { exact: true }).fill('SIRET number')
  await page.waitForTimeout(500)
  await page.reload()
  await expect(page.getByTestId('row-siret')).toContainText('SIRET number')
  await expect(page.getByTestId('save-state')).toHaveText('All changes saved', { timeout: 20_000 })

  // The live preview follows the condition.
  await page.getByTestId('show-preview').click()
  const preview = page.getByTestId('form-preview')
  await expect(preview.getByText('Need a callback?')).toBeVisible()
  await expect(preview.getByText('Phone number')).toHaveCount(0)
  await preview.getByRole('radio', { name: 'Yes', exact: true }).click()
  await expect(preview.getByText('Phone number')).toBeVisible()
  await shot(page, '03-preview')
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)

  // The Logic tab lists the condition.
  await page.getByRole('tab', { name: 'Logic', exact: true }).click()
  await expect(page.getByTestId('logic-tab')).toContainText('Phone number')

  // The JSON tab holds the same definition.
  await page.getByRole('tab', { name: /JSON/ }).click()
  await expect(page.getByTestId('json-tab')).toContainText('Valid definition')
  // The editor only renders what is on screen; the check lists the new message (not yet in French).
  await expect(page.getByTestId('json-issues')).toContainText('/schema/properties/siret/x-cms/messages/pattern')
  await shot(page, '04-json')

  // Settings and Share.
  await page.getByRole('tab', { name: 'Settings' }).click()
  await expect(page.getByTestId('settings-panel')).toBeVisible()
  await shot(page, '05-settings')

  // Publish, with the list of changes.
  await page.getByTestId('publish').click()
  await expect(page.getByTestId('publish-diff')).toContainText('Phone number')
  await shot(page, '06-publish')
  await page.getByRole('dialog').getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Published as version 1')).toBeVisible()

  // Schedule the next publication for tomorrow, see it in the header, cancel it.
  await page.getByTestId('publish').click()
  const publishDialog = page.getByRole('dialog')
  await publishDialog.getByRole('radio', { name: 'Schedule' }).click()
  await schedulePick(page, publishDialog)
  await publishDialog.getByTestId('publish-confirm').click()
  await expect(page.getByTestId('schedule-indicator')).toContainText('Publishes')
  await shot(page, '06b-scheduled')
  await page.getByTestId('schedule-indicator').click()
  await page.getByTestId('schedule-popover').getByRole('button', { name: 'Cancel the schedule' }).click()
  await expect(page.getByTestId('schedule-indicator')).toHaveCount(0)

  // On the site: a wrong SIRET shows the form's own message, a right one is sent.
  await page.goto(`${CLIENT_URL}/forms/${slug}`)
  const site = page.locator('form[data-form-root][data-ready]')
  await expect(site).toBeAttached()
  await site.getByLabel(/^SIRET number/).fill('123')
  await site.getByRole('button', { name: 'Submit' }).click()
  await expect(site.getByText('Enter a valid SIRET number').first()).toBeVisible()
  await site.getByLabel(/^SIRET number/).fill('73282932000074')
  await site.getByRole('button', { name: 'Submit' }).click()
  await expect(page.locator('[data-form-state="sent"]')).toBeVisible()
  await page.goto(`${STRAPI_URL}/admin/plugins/forms/forms/${formId}`)
  await expect(page.getByTestId('canvas')).toBeVisible()

  await page.getByRole('tab', { name: 'Share', exact: true }).click()
  await expect(page.getByTestId('share-url-en')).toHaveValue(new RegExp(`/forms/${slug}$`))
  await expect(page.getByTestId('share-qr')).toBeVisible()
  await expect(page.getByTestId('share-script')).toContainText(`data-form="${slug}"`)
  await shot(page, '07-share')

  // A visitor submits it (public API).
  const headers = { 'x-forwarded-for': `203.0.113.${Math.floor(Math.random() * 200) + 20}` }
  const submitted = await page.request.post(`${STRAPI_URL}/api/forms/${slug}/submissions`, {
    headers,
    data: { answers: { callback: true, phone: '+33 6 12 34 56 78' }, locale: 'en', elapsedMs: 9000, sourcePage: `/forms/${slug}` },
  })
  expect(submitted.status()).toBe(201)
  // The condition holds on the server too: without "yes", a phone answer is dropped, not stored.
  const hidden = await page.request.post(`${STRAPI_URL}/api/forms/${slug}/submissions`, {
    headers,
    data: { answers: { callback: false, phone: 'dropped' }, locale: 'en', elapsedMs: 9000 },
  })
  expect(hidden.status()).toBe(201)

  // The table.
  await page.goto(`${STRAPI_URL}/admin/plugins/forms/forms/${formId}/submissions`)
  const table = page.getByTestId('submissions-table')
  await expect(table).toContainText('+33 6 12 34 56 78')
  await expect(table).not.toContainText('dropped')
  await expect(table.locator('thead')).toContainText('Phone number')
  await shot(page, '08-submissions')

  // The submission page, at the URL the staff emails link to.
  const id = (await submitted.json()).data.id as string
  await page.goto(`${STRAPI_URL}/admin/plugins/forms/forms/${formId}/submissions/${id}`)
  await expect(page.getByTestId('submission-detail')).toContainText('+33 6 12 34 56 78')
  await shot(page, '09-detail')
  await expect(page.getByTestId('submission-information')).toContainText('v1')
  // Staff with "Change status, notes, assignee" (here a super admin) can add a note.
  await page.getByLabel('New note (staff only)').fill('Called back on Monday')
  await page.getByRole('button', { name: 'Add the note' }).click()
  await expect(page.getByRole('complementary', { name: 'Notes' })).toContainText('Called back on Monday')
  // Back to the table (Escape, as the Back link), then the CSV export from the Export menu.
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('submissions-table')).toBeVisible()
  await page.getByTestId('export-menu').click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-csv').click()])
  expect(download.suggestedFilename()).toMatch(new RegExp(`^${slug}-\\d{4}-\\d{2}-\\d{2}\\.csv$`))
  const csv = await readFile((await download.path())!, 'utf8')
  expect(csv).toContain('Phone number')
  expect(csv).toContain('+33 6 12 34 56 78')
})
