/**
 * The newsletter (apps/strapi/src/api/newsletter-subscriber): sign-up with
 * double opt-in, confirmation and one-click unsubscribe.
 *
 * - `POST /api/newsletter/subscribe`: `newsletterSubscribeRequestSchema`, the
 *   same neutral answer whatever the address (no enumeration).
 * - `POST /api/newsletter/confirm` `{ token }`: the confirm page's button
 *   (the email links to the site's page; opening it changes nothing, as
 *   mail scanners open links).
 * - `GET /api/newsletter/unsubscribe?token=`: checks an unsubscribe link,
 *   changes nothing (mail scanners follow links).
 * - `POST /api/newsletter/unsubscribe`: the token in the body (the site's
 *   confirm button) or the query with `List-Unsubscribe=One-Click` (RFC 8058).
 *
 * Strapi parses bodies and queries with these schemas and documents the
 * routes with them, so `$api` types them; the site's forms validate with
 * `newsletterFieldsSchema`.
 */
import { z } from 'zod';

export const NEWSLETTER_LIMITS = {
  email: 254,
  consentText: 500,
  token: 512,
} as const;

export const NEWSLETTER_STATUSES = ['pending', 'subscribed', 'unsubscribed', 'bounced'] as const;
export type NewsletterStatus = (typeof NEWSLETTER_STATUSES)[number];

/** Where a subscription came from. `profile` and `admin` are set by the server only. */
export const NEWSLETTER_SOURCES = ['footer', 'section', 'profile', 'admin'] as const;
export type NewsletterSource = (typeof NEWSLETTER_SOURCES)[number];

/** What the public form may claim as its source. */
export const NEWSLETTER_FORM_SOURCES = ['footer', 'section'] as const;

/**
 * The one answer to every accepted sign-up: new, pending, already subscribed,
 * rate limited per address or dropped as spam alike.
 */
export const NEWSLETTER_SUBSCRIBE_MESSAGE =
  'Thanks! Check your inbox: we sent you an email to confirm your subscription.';

const emailSchema = z
  .string()
  .trim()
  .min(1, { error: 'Please enter your email address' })
  .max(NEWSLETTER_LIMITS.email, { error: `Your email address must be at most ${NEWSLETTER_LIMITS.email} characters` })
  .email({ error: 'Enter a valid email address, like name@example.com' });

const localeSchema = z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/, { error: 'locale must be a locale code' });

// ─── What the visitor fills in ────────────────────────────────────────────────

export const newsletterFieldsSchema = z.strictObject({
  email: emailSchema,
});
export type NewsletterFields = z.infer<typeof newsletterFieldsSchema>;

// ─── POST /api/newsletter/subscribe ───────────────────────────────────────────

export const newsletterSubscribeRequestSchema = newsletterFieldsSchema.extend({
  /** The language of the emails (the page's locale). Strapi's default locale when absent or unknown. */
  locale: localeSchema.optional(),
  /** The form: the footer or a page section. */
  source: z.enum(NEWSLETTER_FORM_SOURCES).optional(),
  /** The consent wording the form showed, kept with the subscription. */
  consentText: z.string().trim().max(NEWSLETTER_LIMITS.consentText).optional(),
  /** Honeypot: hidden from people, filled by bots. */
  website: z.string().max(500).optional(),
  /** Milliseconds between the form appearing and its submission. */
  elapsedMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  /** Cloudflare Turnstile response, required only when Strapi has TURNSTILE_SECRET_KEY. */
  turnstileToken: z.string().max(2048).optional(),
});
export type NewsletterSubscribeRequest = z.infer<typeof newsletterSubscribeRequestSchema>;

export const newsletterSubscribeResponseSchema = z.object({
  data: z.object({ ok: z.literal(true), message: z.string() }),
});
export type NewsletterSubscribeResponse = z.infer<typeof newsletterSubscribeResponseSchema>;

// ─── Tokens (confirm, unsubscribe) ────────────────────────────────────────────

export const newsletterTokenSchema = z.string().min(16).max(NEWSLETTER_LIMITS.token);

/** `?token=`, as documented (`route.request.query`). */
export const newsletterTokenQueryParams = {
  token: newsletterTokenSchema,
};

/** Why a link did not work (`error.details.reason` of a 400). */
export const NEWSLETTER_TOKEN_ERRORS = ['invalid', 'expired'] as const;
export type NewsletterTokenError = (typeof NEWSLETTER_TOKEN_ERRORS)[number];

/** `POST /api/newsletter/confirm`: the token of the confirmation email's link. */
export const newsletterConfirmRequestSchema = z.strictObject({
  token: newsletterTokenSchema,
});
export type NewsletterConfirmRequest = z.infer<typeof newsletterConfirmRequestSchema>;

export const newsletterConfirmResponseSchema = z.object({
  data: z.object({ status: z.literal('subscribed') }),
});
export type NewsletterConfirmResponse = z.infer<typeof newsletterConfirmResponseSchema>;

/** `GET /api/newsletter/unsubscribe?token=`: the link is good; nothing changed yet. */
export const newsletterUnsubscribeCheckResponseSchema = z.object({
  data: z.object({ valid: z.literal(true), status: z.enum(NEWSLETTER_STATUSES) }),
});

/**
 * `POST /api/newsletter/unsubscribe`: `{ token }` as JSON (the site), or the
 * RFC 8058 form body `List-Unsubscribe=One-Click` with `?token=` in the URL.
 */
export const newsletterUnsubscribeRequestSchema = z.object({
  token: newsletterTokenSchema.optional(),
  'List-Unsubscribe': z.literal('One-Click').optional(),
});
export type NewsletterUnsubscribeRequest = z.infer<typeof newsletterUnsubscribeRequestSchema>;

export const newsletterUnsubscribeQueryParams = {
  token: newsletterTokenSchema.optional(),
};

export const newsletterUnsubscribeResponseSchema = z.object({
  data: z.object({ status: z.literal('unsubscribed') }),
});
export type NewsletterUnsubscribeResponse = z.infer<typeof newsletterUnsubscribeResponseSchema>;
