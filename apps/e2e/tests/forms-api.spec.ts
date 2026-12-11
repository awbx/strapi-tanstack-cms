import { expect, test } from '@playwright/test'

import { STRAPI_URL } from './helpers/env'

/*
 * The form builder's public API (README "Forms", packages/forms/SPEC.md §11)
 * on the e2e stack: the seeded examples are served per locale, a valid
 * submission is accepted with its piped success message, an invalid one is
 * refused with field errors. The site's pages come in phase 2.
 */
const api = (path: string) => `${STRAPI_URL}/api/forms${path}`

test('the seeded satisfaction survey is served in English and French', async ({ request }) => {
  const en = await request.get(api('/satisfaction-survey?locale=en'))
  expect(en.status()).toBe(200)
  const fr = await request.get(api('/satisfaction-survey?locale=fr'))
  const body = await fr.json()
  expect(body.data.locale).toBe('fr')
  expect(body.data.title).toBe('Votre avis compte')
  expect(body.data.form.schema.properties.overall.title).toBe('Dans l’ensemble, êtes-vous satisfait·e ?')
  expect(body.data.availability).toBe('open')
})

test('a submission is accepted, an invalid one refused with field errors', async ({ request }) => {
  const ip = `203.0.113.${Math.floor(Math.random() * 200) + 20}`
  const headers = { 'x-forwarded-for': ip }
  const refused = await request.post(api('/satisfaction-survey/submissions'), { headers, data: { answers: { nps: 11 }, elapsedMs: 9000 } })
  expect(refused.status()).toBe(400)
  const errors = (await refused.json()).error.details.errors.map((error: { path: string[] }) => error.path.join('.'))
  expect(errors).toEqual(expect.arrayContaining(['overall', 'nps']))

  const accepted = await request.post(api('/satisfaction-survey/submissions'), {
    headers,
    data: { answers: { overall: 5, nps: 9, contactMe: false }, locale: 'fr', elapsedMs: 9000, sourcePage: '/fr/forms/satisfaction-survey' },
  })
  expect(accepted.status()).toBe(201)
  expect((await accepted.json()).data.success).toEqual({ type: 'another', message: 'Merci pour votre retour !', anotherLabel: expect.any(String) })
})

test('uploads need the ticket of the start call, and get the extension of their type', async ({ request }) => {
  const ip = `203.0.113.${Math.floor(Math.random() * 200) + 20}`
  const headers = { 'x-forwarded-for': ip }
  const pdf = { name: 'resume', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n') }

  const without = await request.post(api('/job-application/files'), { headers, multipart: { field: 'cv', file: pdf } })
  expect(without.status()).toBe(403)
  expect((await without.json()).error.details.code).toBe('START_REQUIRED')

  const start = await request.post(api('/job-application/start'), { headers, data: {} })
  expect(start.status()).toBe(200)
  const { uploadToken } = (await start.json()).data
  expect(typeof uploadToken).toBe('string')

  const uploaded = await request.post(api('/job-application/files'), { headers, multipart: { field: 'cv', uploadToken, file: pdf } })
  expect(uploaded.status()).toBe(201)
  expect((await uploaded.json()).data.name).toBe('resume.pdf')

  const polyglot = await request.post(api('/job-application/files'), { headers, multipart: { field: 'cv', uploadToken, file: { ...pdf, name: 'cv.pdf.hta' } } })
  expect(polyglot.status()).toBe(400)
})
