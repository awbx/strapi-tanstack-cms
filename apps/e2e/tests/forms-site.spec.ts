import { readFileSync } from 'node:fs'

import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'

import { CLIENT_URL } from './helpers/env'
import { closeForm, ensureForm, formSubmissions } from './helpers/strapi'

/*
 * The form builder on the site (apps/client features/forms): the four
 * seeded forms filled as visitors would, a form with every field type
 * (fixtures/all-fields.json, made with @cms/forms by the client's
 * all-fields.fixture.ts), unlisted, signed-in, closed, full and
 * not-yet-open forms, the `sections.form` block on the About page, the
 * embed page and embed.js, the sitemap, and axe on long forms.
 */

const ALL_FIELDS = JSON.parse(readFileSync(new URL('./fixtures/all-fields.json', import.meta.url), 'utf8'))
const t = (en: string, fr = en) => ({ en, fr })
const run = Date.now().toString(36)

/** A one-field form for the access and availability states. */
const tiny = {
  version: 1,
  defaultLocale: 'en',
  locales: ['en', 'fr'],
  schema: { type: 'object', properties: { name: { type: 'string', maxLength: 200, title: t('Your name', 'Votre nom'), 'x-cms': { type: 'shortText' } } }, required: ['name'] },
  uischema: { type: 'VerticalLayout', elements: [{ type: 'Control', scope: '#/properties/name' }] },
  settings: {},
}

/** Each test with its own (benchmarking range) IP: the per-IP limits of one test do not reach the next. */
test.beforeEach(async ({ page }) => {
  const octet = () => Math.floor(Math.random() * 254) + 1
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': `198.18.${octet()}.${octet()}` })
})

const form = (page: Page) => page.locator('form[data-form-root]')

/** Opens a form's page once the form is hydrated (with its draft and prefill applied). */
async function open(page: Page, path: string) {
  const response = await page.goto(path)
  await expect(page.locator('form[data-form-root][data-ready]').first()).toBeAttached()
  return response
}
const next = (page: Page) => form(page).getByRole('button', { name: /^(Next|Suivant)$/ }).click()
const stepTitle = (page: Page) => form(page).locator('h2[tabindex="-1"], h3[tabindex="-1"]')
/** Picks a visually hidden radio (stars, scales, picture choices, yes/no) with the keyboard: focus, Space. */
async function pick(control: Locator) {
  await control.focus()
  await control.press('Space')
  await expect(control).toBeChecked()
}
const group = (scope: Page | Locator, name: string | RegExp) => scope.getByRole('group', { name })

/** A real (tiny) PDF and PNG: the server sniffs the content. */
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

test.describe('seeded forms', () => {
  test('event registration: repeatable attendees, calculated seats, piped success (en)', async ({ page }) => {
    await open(page, '/forms/event-registration')
    await expect(page.getByRole('heading', { level: 1, name: 'Register for the open day' })).toBeVisible()
    const name = group(page, /^Your name/)
    await name.getByLabel(/^First name/).fill('Ada')
    await name.getByLabel(/^Last name/).fill('Lovelace')
    await form(page).getByLabel(/^Email/).fill(`ada-${run}@example.com`)
    await group(page, /^Ticket/).getByLabel('Student (€15)').check()
    const seats = form(page).locator('[data-calculated="seats"]')
    await expect(seats).toHaveText('1')
    await form(page).getByRole('button', { name: 'Add' }).click()
    const first = form(page).locator('[data-repeater-item="0"]')
    await first.getByLabel(/^Name/).fill('Charles Babbage')
    await first.getByLabel(/^Dietary needs/).selectOption('vegetarian')
    await expect(seats).toHaveText('2')
    await form(page).getByLabel(/I agree to the event terms/).check()
    await form(page).getByRole('button', { name: 'Submit' }).click()
    await expect(page.locator('[data-success-message]')).toHaveText('Thank you Ada! 2 seat(s) booked.')
  })

  test('job application: conditional requirement, CV upload with progress and removal, consent', async ({ page }) => {
    await open(page, '/forms/job-application')
    const f = form(page)
    await group(page, /^Full name/).getByLabel(/^First name/).fill('Grace')
    await group(page, /^Full name/).getByLabel(/^Last name/).fill('Hopper')
    await f.getByLabel(/^Email/).fill(`grace-${run}@example.com`)
    await f.getByLabel(/^Phone/).fill('06 12 34 56 78')
    await f.getByLabel(/^Position/).selectOption('designer')
    // Designers must give a portfolio (a condition): the field is now required.
    await expect(f.getByLabel(/^Portfolio link/)).toHaveAttribute('aria-required', 'true')
    await f.getByLabel(/^Portfolio link/).fill('https://grace.example.com')
    const cv = f.locator('[data-field="cv"] input[type="file"]')
    await cv.setInputFiles({ name: 'wrong.pdf', mimeType: 'application/pdf', buffer: PDF })
    await expect(f.getByText('wrong.pdf uploaded.')).toBeAttached()
    await f.getByRole('button', { name: 'Remove wrong.pdf' }).click()
    await expect(f.getByText('wrong.pdf')).toHaveCount(0)
    await cv.setInputFiles({ name: 'cv.pdf', mimeType: 'application/pdf', buffer: PDF })
    await expect(f.getByText('cv.pdf uploaded.')).toBeAttached()
    await f.getByLabel(/^Why this role/).fill('I like building things.')
    await f.getByLabel(/my application is kept/).check()
    await f.getByRole('button', { name: 'Submit' }).click()
    await expect(page.locator('[data-success-message]')).toContainText('within two weeks')
  })

  test('satisfaction survey: rating, NPS, matrix, keyboard ranking, condition, submit another (fr)', async ({ page }) => {
    await open(page, '/fr/forms/satisfaction-survey')
    await expect(page.getByRole('heading', { level: 1, name: 'Votre avis compte' })).toBeVisible()
    const f = form(page)
    await expect(f.getByLabel(/^Que devrions-nous améliorer/)).toHaveCount(0)
    await pick(f.getByRole('radio', { name: '3 étoiles' }))
    // Under 4 stars: "what should we improve?" shows.
    await expect(f.getByLabel(/^Que devrions-nous améliorer/)).toBeVisible()
    await pick(group(page, /^Recommanderiez-vous/).getByRole('radio', { name: /^8/ }))
    await f.getByRole('radio', { name: 'Rapidité Bon' }).check()
    await f.getByRole('radio', { name: 'Qualité Excellent' }).check()
    // Ranking with the keyboard: Service to the top.
    const up = f.getByRole('button', { name: /Service/ }).first()
    await up.focus()
    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
    await expect(f.locator('[data-rank-item]').first()).toHaveAttribute('data-rank-item', 'service')
    await f.getByLabel(/^Que devrions-nous améliorer/).fill('Plus de créneaux.')
    await f.getByRole('button', { name: 'Envoyer' }).click()
    await expect(page.locator('[data-success-message]')).toHaveText('Merci pour votre retour !')
    await page.locator('[data-form-state="sent"]').getByRole('button').click()
    await expect(form(page).getByRole('radio', { name: '3 étoiles' })).not.toBeChecked()
  })

  test('quote request: steps, skip logic, calculated total, piping, resume after reload', async ({ page }) => {
    await open(page, '/forms/quote-request')
    // Until a service is chosen the website extras are skipped: three steps.
    await expect(form(page).getByText(/Step 1 of 3/).first()).toBeAttached()
    await form(page).getByLabel(/^Company/).fill('Analytical Engines')
    await group(page, /^Your name/).getByLabel(/^First name/).fill('Ada')
    await group(page, /^Your name/).getByLabel(/^Last name/).fill('Lovelace')
    await form(page).getByLabel(/^Email/).fill('ada@example.com')
    await next(page)
    await expect(stepTitle(page)).toHaveText('Your project')
    // Per-step validation: nothing chosen yet.
    await next(page)
    await expect(form(page).getByRole('alert')).toBeVisible()
    await group(page, /^What do you need/).getByLabel('A website').check()
    await form(page).getByLabel(/^Number of pages/).fill('4')
    await next(page)
    await expect(stepTitle(page)).toHaveText('Website extras')
    await group(page, /^Extras/).getByLabel(/^Blog/).check()

    // Reload: the answers and the step come back.
    await page.waitForTimeout(700)
    await page.reload()
    await expect(page.locator('form[data-ready]')).toBeAttached()
    await expect(page.getByText('We restored the answers you started earlier.')).toBeVisible()
    await expect(stepTitle(page)).toHaveText('Website extras')
    await expect(group(page, /^Extras/).getByLabel(/^Blog/)).toBeChecked()
    await next(page)
    await expect(stepTitle(page)).toHaveText('Summary')
    // 4 pages × 350 + blog 600.
    await expect(form(page).locator('[data-calculated="estimate"]')).toContainText('2,000')
    await expect(form(page).getByText(/Ada Lovelace, here is our first estimate for Analytical Engines/)).toBeVisible()

    // Back to the project: consulting skips the website extras.
    await form(page).getByRole('button', { name: 'Back' }).click()
    await form(page).getByRole('button', { name: 'Back' }).click()
    await group(page, /^What do you need/).getByLabel('Consulting').check()
    await form(page).getByLabel(/^Hours of consulting/).fill('10')
    await next(page)
    await expect(stepTitle(page)).toHaveText('Summary')
    await expect(form(page).locator('[data-calculated="estimate"]')).toContainText('1,200')
    await form(page).getByRole('button', { name: 'Submit' }).click()
    await expect(page.locator('[data-success-message]')).toHaveText('Thank you Ada, we will send the detailed quote to ada@example.com.')
    // Sent: the draft is gone.
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('cms-form-draft:quote-request')))).toEqual([])
  })

  test('the About page embeds the event registration (sections.form), in English and French', async ({ page }) => {
    await page.goto('/about')
    await expect(page.locator('form[data-ready]')).toBeAttached()
    const section = page.locator('[data-section="form"]')
    await expect(section.getByRole('heading', { name: 'Join our open day' })).toBeVisible()
    await expect(section.locator('form[data-form-slug="event-registration"]')).toBeVisible()
    await page.goto('/fr/about')
    await expect(page.locator('[data-section="form"]').getByRole('heading', { name: 'Venez à notre journée portes ouvertes' })).toBeVisible()
    await expect(page.locator('[data-section="form"]').getByRole('button', { name: 'Envoyer' })).toBeVisible()
  })
})

test.describe('every field type', () => {
  test('a form with every field fills step by step, and the answers arrive', async ({ page }) => {
    test.setTimeout(120_000)
    const saved = await ensureForm('e2e-all-fields', {
      title: t('Every field', 'Tous les champs'),
      description: t('One of each.', 'Un de chaque.'),
      success: { type: 'message', message: t('Thanks {{name.first}}, total {{total}}.') },
      definition: ALL_FIELDS,
    })
    await open(page, '/forms/e2e-all-fields?utm_campaign=spring&email=ada%40example.com')
    const f = form(page)
    // Text (email prefilled from the URL).
    await expect(f.getByLabel(/^Email/)).toHaveValue('ada@example.com')
    await group(page, /^Your name/).getByLabel(/^First name/).fill('Ada')
    await group(page, /^Your name/).getByLabel(/^Last name/).fill('Lovelace')
    await f.getByLabel(/^Nickname/).fill('Countess')
    await f.getByLabel(/^Short bio/).fill('Mathematician.')
    await f.getByLabel(/^Your story/).fill('First paragraph.\n\nSecond one.')
    await f.getByLabel(/^Phone/).fill('06 12 34 56 78')
    await f.getByLabel(/^Website/).fill('https://ada.example.com')
    await f.getByLabel(/^PIN/).fill('1234')
    await next(page)
    // Numbers.
    await expect(stepTitle(page)).toHaveText('Numbers')
    await f.getByLabel(/^Quantity/).fill('2')
    await f.getByLabel(/^Budget/).fill('100')
    await f.getByRole('slider', { name: /Volume/ }).focus()
    await page.keyboard.press('ArrowRight')
    await f.getByLabel(/^Share/).fill('40')
    await expect(f.locator('[data-calculated="total"]')).toContainText('150')
    await next(page)
    // Dates.
    await f.getByLabel(/^Day/).fill('2027-03-01')
    await f.getByLabel(/^Time/).fill('09:30')
    await f.getByLabel(/^Meeting/).fill('2027-03-01T10:15')
    await group(page, /^Stay/).getByLabel('From').fill('2027-04-01')
    await group(page, /^Stay/).getByLabel('To').fill('2027-04-05')
    await group(page, /^Length/).getByLabel('Hours').fill('1')
    await group(page, /^Length/).getByLabel('Minutes').fill('30')
    await next(page)
    // Choices.
    await f.getByLabel(/^Plan/).selectOption('pro')
    await f.getByRole('combobox', { name: /^City/ }).click()
    await page.getByRole('listbox').getByRole('option', { name: 'Lyon' }).click()
    await group(page, /^Topics/).getByLabel('Design').check()
    await group(page, /^Size/).getByLabel('Other…').check()
    await group(page, /^Size/).getByPlaceholder('Please specify').fill('XXL')
    await group(page, /^Days/).getByLabel('Tuesday').check()
    await pick(group(page, /^Tell us more/).getByLabel('Yes'))
    await f.getByLabel(/^Details/).fill('Some details.')
    await f.getByRole('combobox', { name: /^Event/ }).click()
    await page.getByRole('listbox').getByRole('option').first().click()
    await pick(group(page, /^Favourite colour/).getByRole('radio', { name: /Blue/ }))
    await next(page)
    // Pro extras (shown for the Pro plan only).
    await expect(stepTitle(page)).toHaveText('Pro extras')
    await group(page, /^Extras/).getByLabel('Single sign-on').check()
    await next(page)
    // Survey.
    await pick(f.getByRole('radio', { name: '4 stars' }))
    await pick(group(page, /^Recommend us/).getByRole('radio', { name: /^10/ }))
    await pick(f.getByRole('radio', { name: 'Speed Great' }))
    await pick(f.getByRole('radio', { name: 'Quality Good' }))
    await f.getByRole('button', { name: 'Move Speed up' }).click()
    await next(page)
    // People.
    const address = group(page, /^Address/)
    await address.getByLabel(/^Address/).first().fill('1 Main St')
    await address.getByLabel(/^City/).fill('Lyon')
    await address.getByLabel(/^Country/).selectOption('FR')
    await f.locator('[data-field="country"]').getByRole('combobox').click()
    await page.getByLabel('Search a country').fill('Morocco')
    await page.getByRole('listbox').getByRole('option', { name: 'Morocco' }).click()
    await f.locator('[data-field="language"]').getByRole('combobox').click()
    await page.getByLabel('Search a language').fill('French')
    await page.getByRole('listbox').getByRole('option', { name: 'French' }).click()
    await f.getByRole('button', { name: 'Add' }).click()
    await f.locator('[data-repeater-item="0"]').getByLabel(/^Guest name/).fill('Charles')
    await f.locator('[data-repeater-item="0"]').getByLabel(/^Age/).fill('40')
    await next(page)
    // Files and place.
    await f.locator('[data-field="attachment"] input[type="file"]').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: PDF })
    await expect(f.getByText('notes.pdf uploaded.')).toBeAttached()
    await f.locator('[data-field="photo"] input[type="file"]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG })
    await expect(f.getByText('me.png uploaded.')).toBeAttached()
    // Signature: drawn with the mouse.
    const pad = f.locator('[data-field="signature"] canvas')
    await pad.scrollIntoViewIfNeeded()
    const box = (await pad.boundingBox())!
    await page.mouse.move(box.x + 20, box.y + 40)
    await page.mouse.down()
    await page.mouse.move(box.x + 120, box.y + 60, { steps: 8 })
    await page.mouse.move(box.x + 200, box.y + 30, { steps: 8 })
    await page.mouse.up()
    await f.getByRole('button', { name: 'Use this signature' }).click()
    await expect(f.getByText('Signature saved.')).toBeVisible()
    // Map pin: the coordinates (the map's keyboard alternative).
    await f.getByLabel('Latitude').fill('45.76')
    await f.getByLabel('Longitude').fill('4.84')
    await next(page)
    // The rest.
    await f.getByLabel('Colour code').fill('#336699')
    await expect(f.getByText('Ada, your total is €150.00.')).toBeVisible()
    await f.getByLabel(/I agree to the terms/).check()
    await f.getByRole('button', { name: 'Submit' }).click()
    await expect(page.locator('[data-success-message]')).toHaveText('Thanks Ada, total €150.00.')

    const [submission] = await formSubmissions(saved.id)
    expect(submission!.answers).toMatchObject({
      name: { first: 'Ada', last: 'Lovelace' },
      email: 'ada@example.com',
      phone: '+33612345678',
      // Passwords are stored hashed, and the admin only says one was given.
      pin: 'set',
      quantity: 2,
      budget: 100,
      total: 150,
      share: 40,
      day: '2027-03-01',
      hour: '09:30:00',
      stay: { start: '2027-04-01', end: '2027-04-05' },
      length: 'PT1H30M',
      plan: 'pro',
      city: 'lyon',
      topics: ['design'],
      size: 'XXL',
      days: ['tue'],
      wantsMore: true,
      details: 'Some details.',
      colour: 'blue',
      extras: ['sso'],
      stars: 4,
      nps: 10,
      aspects: { speed: '3', quality: '2' },
      priorities: ['price', 'speed', 'quality'],
      address: { line1: '1 Main St', city: 'Lyon', country: 'FR' },
      country: 'MA',
      language: 'fr',
      guests: [{ name: 'Charles', age: 40 }],
      spot: { lat: 45.76, lng: 4.84 },
      favourite: '#336699',
      campaign: 'spring',
      terms: true,
    })
    const answers = submission!.answers!
    expect(answers.attachment).toHaveLength(1)
    expect(answers.photo).toHaveLength(1)
    expect(typeof answers.signature).toBe('string')
    expect(typeof answers.event).toBe('string')
    expect(answers.volume).toBeGreaterThan(0)
  })
})

test.describe('access and availability', () => {
  test('an unlisted form: 404 without its link, private and noindex with it, never in the sitemap', async ({ page, request }) => {
    const saved = await ensureForm('e2e-unlisted', { access: 'unlisted', title: t('Secret survey'), definition: tiny })
    const missing = await page.goto('/forms/e2e-unlisted')
    expect(missing!.status()).toBe(404)
    const found = await open(page, `/forms/e2e-unlisted?token=${saved.accessToken}`)
    expect(found!.status()).toBe(200)
    expect(found!.headers()['cache-control']).toContain('private')
    expect(found!.headers()['x-robots-tag']).toBe('noindex')
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached()
    await form(page).getByLabel(/^Your name/).fill('Ada')
    await form(page).getByRole('button', { name: 'Submit' }).click()
    await expect(page.locator('[data-form-state="sent"]')).toBeVisible()

    const sitemap = await (await request.get('/sitemap.xml')).text()
    expect(sitemap).toContain('/forms/quote-request</loc>')
    expect(sitemap).toContain('/fr/forms/quote-request</loc>')
    expect(sitemap).not.toContain('e2e-unlisted')
  })

  test('a signed-in-only form sends visitors to sign in, and back', async ({ page }) => {
    await ensureForm('e2e-members', { access: 'signed-in', title: t('Members only'), definition: tiny })
    await page.goto('/forms/e2e-members')
    await expect(page).toHaveURL(/\/auth\/sign-in\?nextUrl=%2Fforms%2Fe2e-members/)
  })

  test('closed, full and not-yet-open forms show their message instead of the fields', async ({ page, request }) => {
    const closed = await ensureForm('e2e-closed', { title: t('Closed'), closedMessage: t('See you next year.'), definition: tiny })
    await closeForm(closed.id)
    await page.goto('/forms/e2e-closed')
    await expect(page.getByRole('heading', { name: 'This form is closed' })).toBeVisible()
    await expect(page.getByText('See you next year.')).toBeVisible()
    await expect(form(page)).toHaveCount(0)

    await ensureForm('e2e-full', { title: t('Full'), maxSubmissions: 1, definition: tiny })
    const sent = await request.post(`${process.env.E2E_STRAPI_URL ?? 'http://localhost:1337'}/api/forms/e2e-full/submissions`, {
      headers: { 'x-forwarded-for': '198.51.100.250' },
      data: { answers: { name: 'First' }, locale: 'en', elapsedMs: 9000 },
    })
    expect([201, 409]).toContain(sent.status())
    await page.goto('/forms/e2e-full')
    await expect(page.getByRole('heading', { name: 'This form is full' })).toBeVisible()

    await ensureForm('e2e-later', { title: t('Later'), opensAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), definition: tiny })
    await page.goto('/forms/e2e-later')
    await expect(page.getByRole('heading', { name: 'This form is not open yet' })).toBeVisible()
  })
})

test.describe('embedding', () => {
  test('the embed page: the form alone, framable anywhere, noindex', async ({ page }) => {
    const response = await open(page, '/forms/quote-request/embed')
    expect(response!.headers()['content-security-policy']).toContain('frame-ancestors *')
    await expect(page.locator('[data-form-embed="quote-request"] form')).toBeVisible()
    await expect(page.getByRole('banner')).toHaveCount(0)
    await expect(page.getByRole('contentinfo')).toHaveCount(0)
    await expect(page.locator('meta[name="robots"][content="noindex"]').first()).toBeAttached()
  })

  test('embed.js puts an auto-resizing iframe in another site, and tells it when the form is sent', async ({ playwright }) => {
    // The partner page is served by the test (route) from another loopback origin: Chrome's local
    // network checks would treat it as public and block the script; a real partner site is not routed.
    const browser = await playwright.chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'] })
    const page = await (await browser.newContext()).newPage()
    const site = new URL(CLIENT_URL)
    const host = `${site.protocol}//${site.hostname === 'localhost' ? '127.0.0.1' : 'localhost'}:${site.port || 80}`
    await page.route(`${host}/partner.html`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html lang="en"><head><title>Partner</title></head><body><h1>Partner site</h1>
          <script>window.sent = []; window.addEventListener('cms-form:submitted', (e) => window.sent.push(e.detail.slug + ':' + typeof e.detail.id))</script>
          <script src="${CLIENT_URL}/forms/embed.js" data-form="satisfaction-survey" async></script></body></html>`,
      }),
    )
    await page.goto(`${host}/partner.html`)
    const frame = page.locator('iframe[data-cms-form="satisfaction-survey"]')
    // Titled and sized by the form once it is loaded (not the 600 it starts with).
    await expect(frame).toHaveAttribute('title', 'How did we do?')
    await expect.poll(async () => Number(await frame.getAttribute('height'))).not.toBe(600)
    expect(new URL((await frame.getAttribute('src'))!).searchParams.get('source')).toBe(`${host}/partner.html`)
    const before = Number(await frame.getAttribute('height'))
    const inner = page.frameLocator('iframe[data-cms-form="satisfaction-survey"]')
    await pick(inner.getByRole('radio', { name: '2 stars' }))
    // A condition shows one more field: the frame grows.
    await expect.poll(async () => Number(await frame.getAttribute('height'))).toBeGreaterThan(before)
    await pick(inner.getByRole('group', { name: /^How likely/ }).getByRole('radio', { name: /^6/ }))
    await inner.getByRole('button', { name: 'Submit' }).click()
    await expect(inner.locator('[data-form-state="sent"]')).toBeVisible()
    await expect.poll(() => page.evaluate(() => (window as unknown as { sent: string[] }).sent)).toEqual(['satisfaction-survey:string'])
    await browser.close()
  })
})

test.describe('accessibility of long forms', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`axe: every step of the all-fields form and the job application (${theme})`, async ({ page }) => {
      await ensureForm('e2e-all-fields', { definition: ALL_FIELDS })
      const scan = async (name: string) => {
        await page.evaluate((dark) => document.documentElement.classList.toggle('dark', dark), theme === 'dark')
        await page.waitForLoadState('networkidle')
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).include('main').analyze()
        const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
        expect(blocking.map((v) => `${name}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
      }
      await open(page, '/forms/job-application')
      await scan('job application')
      await form(page).getByRole('button', { name: 'Submit' }).click()
      await expect(form(page).getByRole('alert')).toBeVisible()
      await scan('job application with errors')

      await open(page, '/forms/e2e-all-fields')
      await page.evaluate(() => Object.keys(localStorage).forEach((key) => localStorage.removeItem(key)))
      await open(page, '/forms/e2e-all-fields')
      // Step through by jumping: answers are not needed for axe, the required ones are filled.
      await group(page, /^Your name/).getByLabel(/^First name/).fill('Ada')
      await group(page, /^Your name/).getByLabel(/^Last name/).fill('Lovelace')
      await form(page).getByLabel(/^Email/).fill('ada@example.com')
      for (let step = 1; step <= 8; step++) {
        await scan(`all fields, step ${step}`)
        const button = form(page).getByRole('button', { name: 'Next' })
        if (!(await button.count())) break
        await button.click()
        await expect(stepTitle(page)).toBeFocused()
      }
    })
  }
})
