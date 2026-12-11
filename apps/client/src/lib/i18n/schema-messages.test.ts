import {
  accountReauthRequestSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  phoneSendOtpSchema,
  phoneVerifySchema,
  profileAboutSchema,
  profilePreferencesSchema,
  profileWorkSchema,
  resetPasswordSchema,
  signInEmailSchema,
  signUpEmailSchema,
} from '@cms/strapi-schemas/auth'
import { contactFieldsSchema } from '@cms/strapi-schemas/contact'
import { newsletterFieldsSchema } from '@cms/strapi-schemas/newsletter'
import { describe, expect, it } from 'vitest'
import type { z } from 'zod'

import { contactFormSchema, detailsFormSchema, kindFormSchema } from '@/features/workflow-example/schemas' // workflow-example

import { matchSchemaMessage } from './messages/schema'

/*
 * The messages the shared schemas write are msgids: each must be in
 * SCHEMA_MESSAGE_IDS, or it shows in English on every page. zod's own
 * messages (no message written) come from the catalogs by issue code
 * (components/forms/resolver.ts), so they are told apart here by a
 * per-parse error map, which a written message overrides.
 */
const DEFAULT = '<zod default>'

const SCHEMAS: Array<[string, z.ZodType]> = [
  ['contact', contactFieldsSchema],
  ['newsletter', newsletterFieldsSchema],
  ['sign in', signInEmailSchema],
  ['sign up', signUpEmailSchema],
  ['forgot password', forgotPasswordSchema],
  ['reset password', resetPasswordSchema],
  ['change password', changePasswordSchema],
  ['confirm password (account deletion)', accountReauthRequestSchema],
  ['phone', phoneSendOtpSchema],
  ['phone code', phoneVerifySchema],
  ['profile about', profileAboutSchema],
  ['profile work', profileWorkSchema],
  ['profile preferences', profilePreferencesSchema],
  // workflow-example:begin
  ['request kind', kindFormSchema],
  ['request details (room)', detailsFormSchema('room')],
  ['request details (equipment)', detailsFormSchema('equipment')],
  ['request contact', contactFormSchema],
  // workflow-example:end
]

/** Inputs that break as many rules as possible: missing, too short, too long, wrong shape. */
function badInputs(schema: z.ZodType): unknown[] {
  const shape = (schema as unknown as { shape?: Record<string, unknown> }).shape ?? {}
  const keys = Object.keys(shape)
  const all = (value: unknown) => Object.fromEntries(keys.map((key) => [key, value]))
  return [
    {},
    all(''),
    all('a'),
    all('a\nb'),
    all('x'.repeat(10_000)),
    all(-1),
    all(['a\nb', 'x'.repeat(500), ...Array.from({ length: 60 }, (_, i) => `w${i}@example.com`)]),
    { ...all('a'), password: 'short', passwordConfirmation: 'other', items: [{ equipment: '', quantity: 0, note: 'a\nb' }] },
  ]
}

function writtenMessages(schema: z.ZodType) {
  const messages = new Set<string>()
  for (const input of badInputs(schema)) {
    const result = schema.safeParse(input, { error: () => DEFAULT })
    for (const issue of result.error?.issues ?? []) if (issue.message !== DEFAULT) messages.add(issue.message)
  }
  return [...messages]
}

describe('schema messages', () => {
  it.each(SCHEMAS)('%s: every written message is a msgid', (_name, schema) => {
    expect(writtenMessages(schema).filter((message) => !matchSchemaMessage(message))).toEqual([])
  })

  it('sees the written messages (the check is not empty)', () => {
    const seen = SCHEMAS.flatMap(([, schema]) => writtenMessages(schema))
    expect(seen.length).toBeGreaterThan(10)
  })
})
