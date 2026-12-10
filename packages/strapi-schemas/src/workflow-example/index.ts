/**
 * The example request approval workflow (`/api/workflow-example/*`, the
 * `workflow-example` Strapi plugin). Strapi validates bodies and documents the
 * routes with these schemas; the client's stepper validates each step with the
 * same objects, so both sides apply one set of rules.
 *
 * Remove with the rest of the example: `pnpm workflow-example:remove`.
 *
 * Shapes:
 * - `RequestInput`: what the user fills in, by step (`basics`, `details`,
 *   `contact`). Relations are sent as `documentId`s (location, equipment, tags)
 *   and watchers as email addresses.
 * - `WorkflowRequest`: what the API answers, relations populated with safe
 *   fields only (names; never the email of another user).
 *
 * Field errors come back as Strapi's `details.errors` with paths relative to
 * `data` (`['title']`, `['items', 0, 'quantity']`), so a form maps them
 * directly onto its fields.
 */
import { z } from 'zod';

// ─── Enumerations and the state machine ───────────────────────────────────────

export const REQUEST_KINDS = ['room', 'equipment', 'event'] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

export const REQUEST_STATUSES = ['draft', 'submitted', 'in_review', 'changes_requested', 'approved', 'rejected'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const LOCATION_KINDS = ['room', 'storage', 'venue'] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number];

export type Actor = 'user' | 'staff';

/**
 * Every allowed transition, the only place they are defined. Strapi enforces
 * it (`plugin::workflow-example.requests` service); UIs read it to show the
 * actions a status allows.
 */
export const TRANSITIONS = [
  { from: 'draft', to: 'submitted', by: 'user', action: 'submit', note: 'none' },
  { from: 'changes_requested', to: 'submitted', by: 'user', action: 'resubmit', note: 'none' },
  { from: 'submitted', to: 'in_review', by: 'staff', action: 'start_review', note: 'optional' },
  { from: 'in_review', to: 'changes_requested', by: 'staff', action: 'request_changes', note: 'required' },
  { from: 'in_review', to: 'approved', by: 'staff', action: 'approve', note: 'optional' },
  { from: 'in_review', to: 'rejected', by: 'staff', action: 'reject', note: 'required' },
] as const satisfies ReadonlyArray<{
  from: RequestStatus;
  to: RequestStatus;
  by: Actor;
  action: string;
  note: 'none' | 'optional' | 'required';
}>;
export type Transition = (typeof TRANSITIONS)[number];

/** Statuses in which the submitter may change the fields. */
export const EDITABLE_STATUSES = ['draft', 'changes_requested'] as const satisfies readonly RequestStatus[];

export const canEdit = (status: RequestStatus): boolean => (EDITABLE_STATUSES as readonly RequestStatus[]).includes(status);

/** The transitions `actor` may take from `status`. */
export const allowedTransitions = (status: RequestStatus, actor: Actor): Transition[] =>
  TRANSITIONS.filter((t) => t.from === status && t.by === actor);

/** The transition from `from` to `to` by `actor`, or undefined if the state machine forbids it. */
export const findTransition = (from: RequestStatus, to: RequestStatus, actor: Actor): Transition | undefined =>
  TRANSITIONS.find((t) => t.from === from && t.to === to && t.by === actor);

// ─── Limits ───────────────────────────────────────────────────────────────────

export const WORKFLOW_LIMITS = {
  titleMin: 3,
  title: 120,
  description: 2000,
  contactName: 100,
  email: 254,
  note: 2000,
  comment: 2000,
  itemNote: 200,
  quantityMin: 1,
  quantityMax: 50,
  items: 10,
  tags: 5,
  watchers: 10,
} as const;

/** No control characters (line breaks included). */
const SINGLE_LINE = /^[^\p{Cc}]*$/u;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Strapi document ids: 24 lower-case alphanumerics (cuid2). */
const DOCUMENT_ID = /^[a-z0-9]{24}$/;

/**
 * The earliest `neededOn` accepted: today in the time zone where it is still
 * the earliest date (UTC-12), so "today" for any user passes on any server.
 */
export function earliestNeededOn(now: Date = new Date()): string {
  return new Date(now.getTime() - 12 * 3600 * 1000).toISOString().slice(0, 10);
}

export const documentIdSchema = z.string().regex(DOCUMENT_ID, { error: 'Must be a document id' });

// ─── Fields, by step ──────────────────────────────────────────────────────────

const title = z
  .string()
  .trim()
  .min(WORKFLOW_LIMITS.titleMin, { error: `The title needs at least ${WORKFLOW_LIMITS.titleMin} characters` })
  .max(WORKFLOW_LIMITS.title, { error: `The title must be at most ${WORKFLOW_LIMITS.title} characters` })
  .regex(SINGLE_LINE, { error: 'The title must fit on one line' });

const description = z
  .string()
  .trim()
  .max(WORKFLOW_LIMITS.description, { error: `The description must be at most ${WORKFLOW_LIMITS.description} characters` });

const neededOn = z
  .string()
  .regex(ISO_DATE, { error: 'Pick a date' })
  // One message per problem: these only judge a YYYY-MM-DD value (no `abort`,
  // which would also skip the request's cross-field rules).
  .refine((value) => !ISO_DATE.test(value) || !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), { error: 'Pick a valid date' })
  .refine((value) => !ISO_DATE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || value >= earliestNeededOn(), {
    error: 'The date must be today or later',
  });

export const requestItemInputSchema = z.strictObject({
  /** `documentId` of a `plugin::workflow-example.equipment`. */
  equipment: documentIdSchema,
  quantity: z
    .number({ error: 'Enter a quantity' })
    .int({ error: 'The quantity must be a whole number' })
    .min(WORKFLOW_LIMITS.quantityMin, { error: `At least ${WORKFLOW_LIMITS.quantityMin}` })
    .max(WORKFLOW_LIMITS.quantityMax, { error: `At most ${WORKFLOW_LIMITS.quantityMax}` }),
  note: z
    .string()
    .trim()
    .max(WORKFLOW_LIMITS.itemNote, { error: `The note must be at most ${WORKFLOW_LIMITS.itemNote} characters` })
    .regex(SINGLE_LINE, { error: 'The note must fit on one line' })
    .optional(),
});
export type RequestItemInput = z.infer<typeof requestItemInputSchema>;

const contactPhone = z
  .string()
  .trim()
  // Empty clears it.
  .regex(/^(\+[1-9]\d{6,14})?$/, { error: 'Use the international format, e.g. +212612345678' });

const email = z
  .string()
  .trim()
  .max(WORKFLOW_LIMITS.email, { error: `At most ${WORKFLOW_LIMITS.email} characters` })
  .email({ error: 'Enter a valid email address, like name@example.com' });

/** Step 1, "Basics": what kind of request, and what it is about. */
export const basicsStepSchema = z.strictObject({
  kind: z.enum(REQUEST_KINDS, { error: 'Choose what you need' }),
  title,
  description: description.optional(),
  /** `documentId`s of the site's categories (`api::category.category`). */
  tags: z.array(documentIdSchema).max(WORKFLOW_LIMITS.tags, { error: `At most ${WORKFLOW_LIMITS.tags} tags` }).optional(),
});

/** Step 2, "Details": when, where (rooms and events) and what (equipment). */
export const detailsStepSchema = z.strictObject({
  neededOn,
  /** `documentId` of a `plugin::workflow-example.location`; required for rooms and events. */
  location: documentIdSchema.nullable().optional(),
  /** Equipment requests only: at least one line. */
  items: z
    .array(requestItemInputSchema)
    .max(WORKFLOW_LIMITS.items, { error: `At most ${WORKFLOW_LIMITS.items} lines` })
    .optional(),
});

/** Step 3, "Contact": who to reach, and colleagues who may follow the request. */
export const contactStepSchema = z.strictObject({
  contactName: z
    .string()
    .trim()
    .min(1, { error: 'Enter a contact name' })
    .max(WORKFLOW_LIMITS.contactName, { error: `At most ${WORKFLOW_LIMITS.contactName} characters` })
    .regex(SINGLE_LINE, { error: 'The name must fit on one line' }),
  contactEmail: email,
  contactPhone: contactPhone.optional(),
  /** Email addresses of existing users who may read the request and its updates (not edit it). */
  watchers: z.array(email).max(WORKFLOW_LIMITS.watchers, { error: `At most ${WORKFLOW_LIMITS.watchers} people` }).optional(),
});

export const REQUEST_STEPS = ['basics', 'details', 'contact'] as const;
export type RequestStep = (typeof REQUEST_STEPS)[number];

export const requestStepSchemas = {
  basics: basicsStepSchema,
  details: detailsStepSchema,
  contact: contactStepSchema,
} as const;

export type BasicsStep = z.infer<typeof basicsStepSchema>;
export type DetailsStep = z.infer<typeof detailsStepSchema>;
export type ContactStep = z.infer<typeof contactStepSchema>;

const requestFieldsSchema = z.strictObject({
  ...basicsStepSchema.shape,
  ...detailsStepSchema.shape,
  ...contactStepSchema.shape,
});

/**
 * The rules between steps: rooms and events need a location, equipment
 * requests at least one item (and no location is asked for).
 */
function kindRules(value: { kind?: RequestKind; location?: string | null; items?: unknown[] }, ctx: z.RefinementCtx) {
  if (!value || typeof value !== 'object') return;
  if ((value.kind === 'room' || value.kind === 'event') && !value.location) {
    ctx.addIssue({ code: 'custom', path: ['location'], message: 'Choose a location' });
  }
  if (value.kind === 'equipment' && !(Array.isArray(value.items) && value.items.length)) {
    ctx.addIssue({ code: 'custom', path: ['items'], message: 'Add at least one item' });
  }
}

/** A complete request, as `POST /requests/:documentId/submit` checks it. */
// `when`: also checked when a field fails, so the user sees every problem at once.
export const requestInputSchema = requestFieldsSchema.superRefine(kindRules, { when: () => true });
export type RequestInput = z.infer<typeof requestFieldsSchema>;

/** A draft: every field optional, those present valid. `kind` is required to create one. */
export const requestDraftSchema = requestFieldsSchema.partial();
export type RequestDraft = z.infer<typeof requestDraftSchema>;

export const requestCreateSchema = requestDraftSchema.extend({ kind: basicsStepSchema.shape.kind });
export type RequestCreate = z.infer<typeof requestCreateSchema>;

/** `POST /requests` body. */
export const requestCreateBodySchema = z.strictObject({ data: requestCreateSchema });
/** `PUT /requests/:documentId` body. */
export const requestUpdateBodySchema = z.strictObject({ data: requestDraftSchema });

// ─── Comments ─────────────────────────────────────────────────────────────────

export const commentInputSchema = z.strictObject({
  body: z
    .string()
    .trim()
    .min(1, { error: 'Write a comment' })
    .max(WORKFLOW_LIMITS.comment, { error: `At most ${WORKFLOW_LIMITS.comment} characters` }),
});
export type CommentInput = z.infer<typeof commentInputSchema>;
/** `POST /requests/:documentId/comments` body. */
export const commentBodySchema = z.strictObject({ data: commentInputSchema });

// ─── Responses ────────────────────────────────────────────────────────────────

const historyEntrySchema = z.object({
  from: z.enum(REQUEST_STATUSES),
  to: z.enum(REQUEST_STATUSES),
  at: z.string(),
  by: z.enum(['user', 'staff']),
  note: z.string().optional(),
});
export type HistoryEntry = z.infer<typeof historyEntrySchema>;

export const siteSummarySchema = z.object({ documentId: z.string(), name: z.string() });

export const locationSchema = z.object({
  documentId: z.string(),
  name: z.string(),
  kind: z.enum(LOCATION_KINDS),
  capacity: z.number().nullable(),
});
export type Location = z.infer<typeof locationSchema>;

/** A location with its site: `request.location` (location → site, a nested relation). */
export const locationWithSiteSchema = locationSchema.extend({ site: siteSummarySchema.nullable() });

/** A site with its locations (`GET /sites`): sites ← oneToMany → locations. */
export const siteSchema = z.object({
  documentId: z.string(),
  name: z.string(),
  address: z.string().nullable(),
  locations: z.array(locationSchema),
});
export type Site = z.infer<typeof siteSchema>;

export const equipmentSchema = z.object({
  documentId: z.string(),
  name: z.string(),
  sku: z.string(),
  stock: z.number(),
});
export type Equipment = z.infer<typeof equipmentSchema>;

/** `api::category.category`, the site's categories (a cross-plugin relation). */
export const tagSchema = z.object({ documentId: z.string(), name: z.string(), slug: z.string().nullable() });
export type Tag = z.infer<typeof tagSchema>;

/** A line of `request.items`: a repeatable component with a relation to equipment. */
export const requestItemSchema = z.object({
  equipment: equipmentSchema.pick({ documentId: true, name: true, sku: true }).nullable(),
  quantity: z.number(),
  note: z.string().nullable(),
});
export type RequestItem = z.infer<typeof requestItemSchema>;

/** A comment, its author by name only (a user's username or an admin's name). */
export const commentSchema = z.object({
  documentId: z.string(),
  body: z.string(),
  authorType: z.enum(['user', 'staff']),
  authorName: z.string(),
  /** Written by the user reading it. */
  mine: z.boolean(),
  createdAt: z.string(),
});
export type Comment = z.infer<typeof commentSchema>;

export const watcherSchema = z.object({
  name: z.string(),
  /** Only for the submitter, who entered it. */
  email: z.string().optional(),
});

export const workflowRequestSchema = z.object({
  documentId: z.string(),
  kind: z.enum(REQUEST_KINDS),
  title: z.string(),
  description: z.string().nullable(),
  neededOn: z.string().nullable(),
  location: locationWithSiteSchema.nullable(),
  items: z.array(requestItemSchema),
  contactName: z.string().nullable(),
  contactEmail: z.string().nullable(),
  contactPhone: z.string().nullable(),
  tags: z.array(tagSchema),
  watchers: z.array(watcherSchema),
  status: z.enum(REQUEST_STATUSES),
  lastNote: z.string().nullable(),
  history: z.array(historyEntrySchema),
  /** The staff member reviewing it, by name. */
  reviewer: z.object({ name: z.string() }).nullable(),
  comments: z.array(commentSchema),
  /** `owner`: the submitter (may edit and submit); `watcher`: read and comment only. */
  access: z.enum(['owner', 'watcher']),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WorkflowRequest = z.infer<typeof workflowRequestSchema>;

export const requestResponseSchema = z.object({ data: workflowRequestSchema });
export const requestListResponseSchema = z.object({ data: z.array(workflowRequestSchema) });
export const commentResponseSchema = z.object({ data: commentSchema });
export const siteListResponseSchema = z.object({ data: z.array(siteSchema) });
export const equipmentListResponseSchema = z.object({ data: z.array(equipmentSchema) });
export const tagListResponseSchema = z.object({ data: z.array(tagSchema) });

// ─── Server-Sent Events (`GET /requests/:documentId/events`) ─────────────────

/** `event: status`: on connect and on every transition. */
export const statusEventSchema = z.object({
  status: z.enum(REQUEST_STATUSES),
  lastNote: z.string().nullable(),
  updatedAt: z.string(),
});
export type StatusEvent = z.infer<typeof statusEventSchema>;

/** `event: comment`: a new comment (`data` is a `Comment`). */
export const commentEventSchema = commentSchema;
export type CommentEvent = Comment;

export const SSE_EVENTS = { status: 'status', comment: 'comment' } as const;
