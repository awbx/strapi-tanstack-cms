/**
 * The validation messages written in the zod schemas: the shared ones
 * (@cms/strapi-schemas: contact, newsletter, auth, workflow-example), which
 * Strapi returns too, and the client's own. They are English sentences and
 * stay so (API answers are English); the site translates them as msgids,
 * gettext-style: `t.message(text)` in the forms (lib/forms resolver, the
 * error message components).
 *
 * `{n}` stands for a number in the sentence (`At most {n} characters`), so a
 * limit changed in a schema needs no new entry. schema-messages.test.ts
 * checks that the schemas' messages are listed here; translations are in
 * the catalogs (`frSchema` in fr.ts), keyed by these ids.
 */
export const SCHEMA_MESSAGE_IDS = [
  // Contact form (strapi-schemas/contact)
  'Please enter your name',
  'Your name must be at most {n} characters',
  'Your name must fit on one line',
  'Please enter your email address',
  'Your email address must be at most {n} characters',
  'Enter a valid email address, like name@example.com',
  'Company must be at most {n} characters',
  'Company must fit on one line',
  'Subject must be at most {n} characters',
  'Subject must fit on one line',
  'Your message needs at least {n} characters',
  'Your message must be at most {n} characters',
  'Please accept that we store your message to answer it',
  // Auth (strapi-schemas/auth)
  'Enter your phone number',
  'Enter the full number with its country code, e.g. +212612345678',
  'This is not a valid phone number for that country',
  'Password must be at most 72 bytes',
  'The code has 6 digits',
  'Passwords do not match',
  'The new password must be different',
  'Enter your first name',
  'Enter your last name',
  'First name is at most {n} characters',
  'Last name is at most {n} characters',
  'Choose a username',
  'At least {n} characters',
  'At most {n} characters',
  'No spaces at the start or end',
  'A username cannot contain @',
  'Choose a language',
  // Workflow example (strapi-schemas/workflow-example and the client's steps)
  'The title needs at least {n} characters',
  'The title must be at most {n} characters',
  'The title must fit on one line',
  'The description must be at most {n} characters',
  'Pick a date',
  'Pick a valid date',
  'The date must be today or later',
  'Enter a quantity',
  'The quantity must be a whole number',
  'At least {n}',
  'At most {n}',
  'The note must be at most {n} characters',
  'The note must fit on one line',
  'Use the international format, e.g. +212612345678',
  'Choose what you need',
  'At most {n} tags',
  'At most {n} lines',
  'Enter a contact name',
  'The name must fit on one line',
  'At most {n} people',
  'Choose a location',
  'Choose a site',
  'Choose the equipment',
  'Add at least one item',
  'Write a comment',
  'Write a comment first',
  'Invalid value',
  'Enter your password',
  // Server functions' own errors (lib/auth)
  'Sign in first',
  // Contact results (lib/contact/result.ts) and Strapi's answers
  'Please check the form.',
  'Your message is too long.',
  'Your message is too long. Please shorten it.',
] as const

export type SchemaMessageId = (typeof SCHEMA_MESSAGE_IDS)[number]

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Each id with `{n}` as a pattern: `At most 100 characters` → `At most {n} characters`, 100. */
const PATTERNS = SCHEMA_MESSAGE_IDS.filter((id) => id.includes('{n}')).map((id) => ({
  id,
  regex: new RegExp(`^${escape(id).replace('\\{n\\}', '(\\d+)')}$`),
}))

/** The id of a schema message and its number, if it is one. */
export function matchSchemaMessage(text: string): { id: SchemaMessageId; n?: number } | null {
  if ((SCHEMA_MESSAGE_IDS as readonly string[]).includes(text)) return { id: text as SchemaMessageId }
  for (const { id, regex } of PATTERNS) {
    const match = regex.exec(text)
    if (match) return { id, n: Number(match[1]) }
  }
  return null
}
