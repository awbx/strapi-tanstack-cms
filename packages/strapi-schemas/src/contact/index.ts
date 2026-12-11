/**
 * The contact form (`POST /api/contact`, apps/strapi/src/api/contact-message).
 * Strapi parses the body with `contactRequestSchema` and documents it in the
 * OpenAPI spec; the client's form validates the same fields with
 * `contactFieldsSchema`, so both sides apply one set of rules.
 *
 * Strings are trimmed (a check zod applies before the length rules, not a
 * transform, so the JSON Schema still describes them). Unknown keys are
 * refused.
 */
import { z } from 'zod';

export const CONTACT_LIMITS = {
  name: 100,
  email: 254,
  company: 120,
  subject: 150,
  messageMin: 10,
  message: 5000,
} as const;

/** No control characters (line breaks included): these end up in email headers. */
const SINGLE_LINE = /^[^\p{Cc}]*$/u;

const singleLine = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, { error: `${label} must be at most ${max} characters` })
    .regex(SINGLE_LINE, { error: `${label} must fit on one line` });

// ─── What the visitor fills in ────────────────────────────────────────────────

export const contactFieldsSchema = z.strictObject({
  name: singleLine(CONTACT_LIMITS.name, 'Your name').min(1, { error: 'Please enter your name' }),
  email: z
    .string()
    .trim()
    .min(1, { error: 'Please enter your email address' })
    .max(CONTACT_LIMITS.email, { error: `Your email address must be at most ${CONTACT_LIMITS.email} characters` })
    .email({ error: 'Enter a valid email address, like name@example.com' }),
  company: singleLine(CONTACT_LIMITS.company, 'Company').optional(),
  subject: singleLine(CONTACT_LIMITS.subject, 'Subject').optional(),
  message: z
    .string()
    .trim()
    .min(CONTACT_LIMITS.messageMin, { error: `Your message needs at least ${CONTACT_LIMITS.messageMin} characters` })
    .max(CONTACT_LIMITS.message, { error: `Your message must be at most ${CONTACT_LIMITS.message} characters` }),
  consent: z.literal(true, { error: 'Please accept that we store your message to answer it' }),
});
export type ContactFields = z.infer<typeof contactFieldsSchema>;

// ─── What the form adds ───────────────────────────────────────────────────────

export const contactRequestSchema = contactFieldsSchema.extend({
  /** Honeypot: hidden from people, filled by bots. Anything in it marks the message as spam. */
  website: z.string().max(500).optional(),
  /** Milliseconds between the form appearing and its submission. Too short (or missing) is a bot. */
  elapsedMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  /** The page the form was on (path only) and its locale, for the editors. */
  pagePath: z
    .string()
    .max(300)
    .regex(/^\/(?![/\\])[^\s]*$/, { error: 'pagePath must be a path on this site' })
    .optional(),
  pageLocale: z
    .string()
    .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/, { error: 'pageLocale must be a locale code' })
    .optional(),
  /** Cloudflare Turnstile response, required only when Strapi has TURNSTILE_SECRET_KEY. */
  turnstileToken: z.string().max(2048).optional(),
});
export type ContactRequest = z.infer<typeof contactRequestSchema>;

/** The answer to an accepted message, spam included (a bot cannot tell the difference). */
export const contactResponseSchema = z.object({ data: z.object({ ok: z.literal(true) }) });
export type ContactResponse = z.infer<typeof contactResponseSchema>;

// ─── Lead form (POST /api/lead-form-submissions) ──────────────────────────────

export const LEAD_FORM_LIMITS = { email: 254, location: 200 } as const;

/**
 * A lead form submission (apps/strapi/src/api/lead-form-submission): an email
 * and where on the site it was left. The inbox status is the team's, never
 * the visitor's: unknown keys are refused.
 */
export const leadFormRequestSchema = z.strictObject({
  email: contactFieldsSchema.shape.email,
  /** Where the form was (a section name or a page path), for the team. */
  location: singleLine(LEAD_FORM_LIMITS.location, 'location').optional(),
  /** Honeypot: hidden from people, filled by bots. */
  website: z.string().max(500).optional(),
  /** Milliseconds between the form appearing and its submission. */
  elapsedMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  /** Cloudflare Turnstile response, required only when Strapi has TURNSTILE_SECRET_KEY. */
  turnstileToken: z.string().max(2048).optional(),
});
export type LeadFormRequest = z.infer<typeof leadFormRequestSchema>;

/** The answer to every accepted lead, bots included (a bot cannot tell the difference). */
export const leadFormResponseSchema = contactResponseSchema;
export type LeadFormResponse = ContactResponse;

/** Links in a message (`http://`, `https://`, `www.`): more than the limit reads as spam. */
export function countLinks(text: string): number {
  return text.match(/\bhttps?:\/\/|\bwww\./gi)?.length ?? 0;
}
