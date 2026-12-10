/**
 * The stepper's form values and their schemas, built from the shared request
 * schemas (@cms/strapi-schemas/workflow-example, the rules Strapi applies).
 * The forms hold strings for empty inputs; `toInput` turns a step's values
 * into the API's partial input.
 */
import {
  basicsStepSchema,
  contactStepSchema,
  detailsStepSchema,
  earliestNeededOn,
  REQUEST_KINDS,
  type RequestDraft,
  type RequestKind,
  requestItemInputSchema,
  WORKFLOW_LIMITS,
  type WorkflowRequest,
} from '@cms/strapi-schemas/workflow-example'
import { z } from 'zod'

export const STEP_IDS = ['kind', 'details', 'contact', 'review'] as const
export type StepId = (typeof STEP_IDS)[number]
export type FieldStepId = Exclude<StepId, 'review'>

/** Kinds that take place somewhere: they need a location. */
export const needsLocation = (kind: RequestKind | '' | undefined) => kind === 'room' || kind === 'event'

/** Step 1 (the API's "basics"): kind, title, description, tags. */
export const kindFormSchema = z.object({
  kind: z.union([z.enum(REQUEST_KINDS), z.literal('')]).refine((kind) => kind.length > 0, 'Choose what you need'),
  title: basicsStepSchema.shape.title,
  description: z.string().max(WORKFLOW_LIMITS.description, `At most ${WORKFLOW_LIMITS.description} characters`),
  tags: z.array(z.string()).max(WORKFLOW_LIMITS.tags, `At most ${WORKFLOW_LIMITS.tags} tags`),
})

const itemFormSchema = z.object({
  equipment: z.string().min(1, 'Choose the equipment'),
  quantity: requestItemInputSchema.shape.quantity,
  note: z.string().max(WORKFLOW_LIMITS.itemNote, `At most ${WORKFLOW_LIMITS.itemNote} characters`),
})

const detailsFormBase = z.object({
  neededOn: detailsStepSchema.shape.neededOn,
  /** Not sent: narrows the location select. */
  site: z.string(),
  location: z.string(),
  items: z.array(itemFormSchema).max(WORKFLOW_LIMITS.items, `At most ${WORKFLOW_LIMITS.items} lines`),
})

/** The Details step depends on the kind chosen in step 1: a location, or equipment lines. */
export function detailsFormSchema(kind: RequestKind | '') {
  return detailsFormBase.superRefine((values, ctx) => {
    if (needsLocation(kind)) {
      if (!values.site) ctx.addIssue({ code: 'custom', path: ['site'], message: 'Choose a site' })
      if (!values.location) ctx.addIssue({ code: 'custom', path: ['location'], message: 'Choose a location' })
    }
    if (kind === 'equipment' && values.items.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['items'], message: 'Add at least one item' })
    }
  })
}

export const contactFormSchema = z.object({
  contactName: contactStepSchema.shape.contactName,
  contactEmail: contactStepSchema.shape.contactEmail,
  contactPhone: contactStepSchema.shape.contactPhone.unwrap(),
  watchers: contactStepSchema.shape.watchers.unwrap(),
})

export type KindForm = z.infer<typeof kindFormSchema>
export type DetailsForm = z.infer<typeof detailsFormBase>
export type ContactForm = z.infer<typeof contactFormSchema>
export type RequestFormValues = KindForm & DetailsForm & ContactForm

export const emptyFormValues: RequestFormValues = {
  kind: '',
  title: '',
  description: '',
  tags: [],
  neededOn: '',
  site: '',
  location: '',
  items: [],
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  watchers: [],
}

/** A saved request as form values (resuming a draft, editing after changes were requested). */
export function fromRequest(request: WorkflowRequest | null | undefined, defaults: Partial<RequestFormValues> = {}): RequestFormValues {
  if (!request) return { ...emptyFormValues, ...defaults }
  return {
    kind: request.kind,
    title: request.title ?? '',
    description: request.description ?? '',
    tags: request.tags.map((tag) => tag.documentId),
    neededOn: request.neededOn ?? '',
    site: request.location?.site?.documentId ?? '',
    location: request.location?.documentId ?? '',
    items: request.items.map((item) => ({ equipment: item.equipment?.documentId ?? '', quantity: item.quantity, note: item.note ?? '' })),
    contactName: request.contactName ?? defaults.contactName ?? '',
    contactEmail: request.contactEmail ?? defaults.contactEmail ?? '',
    contactPhone: request.contactPhone ?? '',
    watchers: request.watchers.flatMap((watcher) => (watcher.email ? [watcher.email] : [])),
  }
}

/** The fields a step saves, as the API's (strict) partial input. */
export function toInput(step: FieldStepId, values: RequestFormValues): RequestDraft {
  switch (step) {
    case 'kind':
      return { ...(values.kind ? { kind: values.kind } : {}), title: values.title, description: values.description, tags: values.tags }
    case 'details':
      return {
        neededOn: values.neededOn,
        location: needsLocation(values.kind) ? values.location || null : null,
        items:
          values.kind === 'equipment'
            ? values.items.map((item) => ({ equipment: item.equipment, quantity: item.quantity, ...(item.note.trim() ? { note: item.note } : {}) }))
            : [],
      }
    case 'contact':
      // An empty phone clears it.
      return { contactName: values.contactName, contactEmail: values.contactEmail, contactPhone: values.contactPhone, watchers: values.watchers }
  }
}

/** Which step asks for a field, to send a server error back to its step. */
export const FIELD_STEPS: Record<string, FieldStepId> = {
  kind: 'kind',
  title: 'kind',
  description: 'kind',
  tags: 'kind',
  neededOn: 'details',
  site: 'details',
  location: 'details',
  items: 'details',
  contactName: 'contact',
  contactEmail: 'contact',
  contactPhone: 'contact',
  watchers: 'contact',
}

/** Lists of plain values (one field on the form): an error on an entry shows on the list. */
const LIST_FIELDS = new Set(['tags', 'watchers'])

/**
 * A Strapi error body with its field paths as the forms name them:
 * `['watchers', 0]` becomes `['watchers']` (the field showing that list).
 */
export function formErrorBody<T>(body: T): T {
  const error = (body as { error?: { details?: { errors?: { path?: (string | number)[] }[] } } } | null)?.error
  const errors = error?.details?.errors
  if (!errors) return body
  return {
    ...body,
    error: {
      ...error,
      details: {
        ...error.details,
        errors: errors.map((entry) => (entry.path && LIST_FIELDS.has(String(entry.path[0])) ? { ...entry, path: [entry.path[0]!] } : entry)),
      },
    },
  }
}

export { earliestNeededOn }
