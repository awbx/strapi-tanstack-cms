/**
 * The form builder's public API (`/api/forms/*`, the `forms` Strapi plugin;
 * packages/forms/SPEC.md §11). Strapi parses bodies with these schemas and
 * documents the routes with them, so the typed client (`$api`) knows them.
 *
 * The form itself (`form`) is the definition resolved for one locale: plain
 * JSON Schema 2020-12 and a JSON Forms UI schema (`ResolvedForm` of
 * `@cms/forms`), typed loosely here (records) and exactly there.
 *
 * Field errors come back as Strapi's `details.errors` (`{ path, message,
 * name }`, path relative to `answers`), like every other form of the site.
 */
import { z } from 'zod';

/** Form slugs: lower-case words joined by dashes. */
export const FORM_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const formSlugSchema = z.string().max(100).regex(FORM_SLUG, { error: 'Not a form slug' });

/** Who may open a form. `signed-in` needs end-user auth (FEATURES.auth). */
export const FORM_ACCESS = ['public', 'signed-in', 'unlisted'] as const;
export type FormAccess = (typeof FORM_ACCESS)[number];

/**
 * Whether the form takes answers now: `open`, `scheduled` (before opensAt),
 * `closed` (after closesAt or closed by an editor) or `full` (max submissions reached).
 */
export const FORM_AVAILABILITY = ['open', 'scheduled', 'closed', 'full'] as const;
export type FormAvailability = (typeof FORM_AVAILABILITY)[number];

const localeSchema = z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/, { error: 'Not a locale code' });
/** The secret of an unlisted form's link (`?token=`). */
const tokenSchema = z.string().max(100);

// ─── GET /api/forms ──────────────────────────────────────────────────────────

/**
 * Public forms (published, `access: public`): what the site's sitemap lists,
 * one URL per locale of each form. Unlisted and signed-in forms are never
 * listed.
 */
export const publicFormListResponseSchema = z.object({
  data: z.array(
    z.object({
      documentId: z.string(),
      slug: z.string(),
      /** The locales the published version is written in. */
      locales: z.array(z.string()),
      /** When the published version last changed. */
      updatedAt: z.string().nullable(),
    }),
  ),
});
export type PublicFormList = z.infer<typeof publicFormListResponseSchema>['data'];

// ─── GET /api/forms/:slug ─────────────────────────────────────────────────────

export const formQuerySchema = z.object({
  locale: localeSchema.optional(),
  token: tokenSchema.optional(),
});

/** What the visitor sees after submitting (texts resolved; piping done by the renderer, or by the submit answer). */
export const successActionSchema = z.discriminatedUnion('type', [
  /** A message (plain text with `{{field}}` piping; line breaks kept). */
  z.object({ type: z.literal('message'), message: z.string() }),
  /** Go to a URL (absolute, or a path on the site). */
  z.object({ type: z.literal('redirect'), url: z.string() }),
  /** A message, then a "submit another" button. */
  z.object({ type: z.literal('another'), message: z.string(), anotherLabel: z.string() }),
]);
export type SuccessAction = z.infer<typeof successActionSchema>;

export const publicFormSchema = z.object({
  documentId: z.string(),
  slug: z.string(),
  /** The version served: submissions are checked against it. */
  version: z.number().int(),
  /** The locale of the texts (the one asked for when the form has it, else its default). */
  locale: z.string(),
  locales: z.array(z.string()),
  title: z.string(),
  description: z.string(),
  access: z.enum(FORM_ACCESS),
  /** Unlisted forms: noindex, never in the sitemap. */
  noindex: z.boolean(),
  availability: z.enum(FORM_AVAILABILITY),
  opensAt: z.string().nullable(),
  closesAt: z.string().nullable(),
  /** Shown instead of the form when it does not take answers. */
  closedMessage: z.string(),
  /** `ResolvedForm` of @cms/forms: `{ version, locale, defaultLocale, locales, schema, uischema, settings }`. */
  form: z.object({
    version: z.number(),
    locale: z.string(),
    defaultLocale: z.string(),
    locales: z.array(z.string()),
    schema: z.record(z.string(), z.unknown()),
    uischema: z.record(z.string(), z.unknown()),
    settings: z.object({
      submitLabel: z.string(),
      nextLabel: z.string(),
      previousLabel: z.string(),
      progress: z.enum(['steps', 'bar', 'none']),
      resume: z.boolean(),
    }),
  }),
  success: successActionSchema,
  /** Spam defences the renderer must apply: a hidden honeypot field, the fill time, Turnstile when configured. */
  spam: z.object({ honeypotField: z.literal('website'), minFillMs: z.number().int(), turnstile: z.boolean() }),
  /** Upload limits (per file; per submission). */
  files: z.object({ maxFileBytes: z.number().int(), maxSubmissionBytes: z.number().int() }),
});
export type PublicForm = z.infer<typeof publicFormSchema>;

export const publicFormResponseSchema = z.object({ data: publicFormSchema });
export type PublicFormResponse = z.infer<typeof publicFormResponseSchema>;

// ─── GET /api/forms/:slug/options/:field ─────────────────────────────────────

export const formOptionsQuerySchema = z.object({
  locale: localeSchema.optional(),
  token: tokenSchema.optional(),
  /** Search in the labels. */
  q: z.string().max(100).optional(),
});

export const formOptionsResponseSchema = z.object({
  data: z.array(z.object({ value: z.string(), label: z.string() })),
});
export type FormOptionsResponse = z.infer<typeof formOptionsResponseSchema>;

// ─── POST /api/forms/:slug/files ─────────────────────────────────────────────

/**
 * multipart/form-data: `file` (one file), `field` (the file field's path,
 * `cv` or `attendees.photo`), `token` for unlisted forms, `uploadToken`
 * (the ticket POST .../start answered: required, 403 `START_REQUIRED`
 * without a valid one).
 */
export const formFileUploadSchema = z.object({
  field: z.string().max(200),
  token: tokenSchema.optional(),
  uploadToken: z.string().max(100).optional(),
  file: z.unknown(),
});

export const formFileResponseSchema = z.object({
  data: z.object({
    /** Put this in the answers (the file field's value). It cannot be used to read the file back. */
    ref: z.string(),
    name: z.string(),
    size: z.number().int(),
    /** The type read from the file's content (not the browser's claim). */
    type: z.string(),
  }),
});
export type FormFileResponse = z.infer<typeof formFileResponseSchema>;

// ─── POST /api/forms/:slug/start ─────────────────────────────────────────────

export const formStartRequestSchema = z.strictObject({ token: tokenSchema.optional() });
export const formStartResponseSchema = z.object({
  data: z.object({
    ok: z.literal(true),
    /** While the form is open: the ticket file uploads need (`uploadToken`), for this visitor, until `uploadTokenExpiresAt`. */
    uploadToken: z.string().optional(),
    uploadTokenExpiresAt: z.string().optional(),
  }),
});

// ─── POST /api/forms/:slug/submissions ───────────────────────────────────────

export const formSubmissionRequestSchema = z.strictObject({
  /** The answers, keyed by field name (packages/forms/SPEC.md §8). */
  answers: z.record(z.string(), z.unknown()),
  /** The locale the visitor filled the form in (messages and emails use it). */
  locale: localeSchema.optional(),
  /** The version the form was rendered from (informative: answers are checked against the published one). */
  version: z.number().int().optional(),
  token: tokenSchema.optional(),
  /** Honeypot: hidden from people, filled by bots. */
  website: z.string().max(500).optional(),
  /** Milliseconds between the form appearing and its submission. */
  elapsedMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  /**
   * The page the form was on: a path on this site (its page, a page with the
   * block, the embed), or the http(s) URL of another site's page embedding it
   * (SPEC.md §16).
   */
  sourcePage: z
    .string()
    .max(300)
    .regex(/^(\/(?![/\\])|https?:\/\/[^/\s]+)[^\s]*$/, { error: 'sourcePage must be a path on this site or an http(s) URL' })
    .optional(),
  turnstileToken: z.string().max(2048).optional(),
});
export type FormSubmissionRequest = z.infer<typeof formSubmissionRequestSchema>;

export const formSubmissionResponseSchema = z.object({
  data: z.object({
    /** The submission's id (documentId). */
    id: z.string(),
    /** What to show: texts resolved in the submission's locale, answers piped in. */
    success: successActionSchema,
  }),
});
export type FormSubmissionResponse = z.infer<typeof formSubmissionResponseSchema>;

/** `error.details.code` of refused submissions (status 400, 401, 403, 404, 409, 429). */
export const FORM_ERROR_CODES = [
  'NOT_FOUND',
  'AUTH_REQUIRED',
  'CLOSED',
  'SCHEDULED',
  'FULL',
  'DUPLICATE',
  'VALIDATION',
  'FILE_TYPE',
  'FILE_TOO_LARGE',
  'RATE_LIMITED',
  'CAPTCHA',
  'START_REQUIRED',
  'UPLOAD_QUOTA',
] as const;
export type FormErrorCode = (typeof FORM_ERROR_CODES)[number];
