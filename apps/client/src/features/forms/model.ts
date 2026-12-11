/**
 * What the site's form renderer computes from a resolved form and the
 * answers, framework-free (unit-tested): the conditions and calculations
 * (`settle` of @cms/forms, the server's own engine), where each validation
 * error shows, prefill from the URL and the profile, and the draft kept in
 * the browser between visits.
 */
import {
  fieldTypeOf,
  settle,
  type DataFieldType,
  type FieldError,
  type FormState,
  type JsonSchema,
  type ResolvedForm,
} from '@cms/forms'

export type Answers = Record<string, unknown>

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Drops what counts as "no answer" (empty strings, null, empty objects), recursively; trims nothing (the server does). */
export function cleanValues(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => cleanValues(item))
  if (isObject(value)) {
    const out: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value)) {
      const cleaned = cleanValues(child)
      if (cleaned === undefined || cleaned === null || (typeof cleaned === 'string' && cleaned.trim() === '')) continue
      if (isObject(cleaned) && Object.keys(cleaned).length === 0) continue
      out[key] = cleaned
    }
    return out
  }
  if (typeof value === 'number' && !Number.isFinite(value)) return undefined
  return value
}

export interface LiveForm {
  /** The answers as the server will see them: calculations computed, hidden answers dropped. */
  data: Answers
  state: FormState
}

/** Conditions and calculations for the current answers (the same engine as the server). */
export function liveForm(form: Pick<ResolvedForm, 'schema' | 'uischema'>, values: Answers): LiveForm {
  const cleaned = (cleanValues(structuredClone(values)) ?? {}) as Answers
  const { data, state } = settle(cleaned, form)
  return { data, state }
}

/** The field type at a data path with indexes (`attendees.0.name`). */
export function fieldAt(schema: JsonSchema, path: string): { type: DataFieldType | null; schema?: JsonSchema } {
  const segments = path.split('.')
  let container: JsonSchema | undefined = schema
  let field: JsonSchema | undefined
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i]!
    if (/^\d+$/.test(segment)) continue
    field = container?.properties?.[segment]
    if (!field) return { type: null }
    if (fieldTypeOf(field) === 'repeater') container = field.items
    else if (i < segments.length - 1) return { type: fieldTypeOf(field), schema: field }
  }
  return { type: fieldTypeOf(field), schema: field }
}

/** Composites whose parts show their own errors. */
const COMPOSITES = new Set<DataFieldType>(['fullName', 'address', 'dateRange'])

/**
 * Where an error shows: the field (`email`, `attendees.0.name`), or a part
 * of a composite (`name.first`, `address.city`, `when.end`). Errors deeper
 * in a field (`cv.0`, `aspects.speed`) show on the field. `''`: the whole form.
 */
export function errorTarget(schema: JsonSchema, path: readonly string[]): string {
  if (path.length === 0) return ''
  const [name, ...rest] = path
  let field = schema.properties?.[name!]
  const out = [name!]
  let remaining = rest
  if (field && fieldTypeOf(field) === 'repeater' && rest.length >= 2 && /^\d+$/.test(rest[0]!)) {
    out.push(rest[0]!, rest[1]!)
    field = field.items?.properties?.[rest[1]!]
    remaining = rest.slice(2)
  }
  const type = fieldTypeOf(field)
  if (type && COMPOSITES.has(type) && remaining[0] && !/^\d+$/.test(remaining[0])) out.push(remaining[0])
  return out.join('.')
}

/** Errors by where they show (the first message per place); errors about the whole form under `''`. */
export function errorMap(schema: JsonSchema, errors: ReadonlyArray<Pick<FieldError, 'path' | 'message'>>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const error of errors) {
    const target = errorTarget(schema, error.path)
    if (!(target in out)) out[target] = error.message
  }
  return out
}

/** The field path of an error target (`name.first` → `name`, `attendees.0.name` stays). */
export function targetField(schema: JsonSchema, target: string): string {
  const parts = target.split('.')
  const { type } = fieldAt(schema, parts.slice(0, -1).join('.') || parts[0]!)
  if (parts.length > 1 && type && COMPOSITES.has(type)) return parts.slice(0, -1).join('.')
  return target
}

/** The step (index in the Categorization) that shows a target, if any. */
export function stepOf(form: Pick<ResolvedForm, 'schema'>, state: FormState, target: string): number | undefined {
  return state.fields.get(targetField(form.schema, target))?.step
}

// ─── Initial values and prefill ──────────────────────────────────────────────

/** Schema defaults of the root fields (a slider starts at its default). */
export function defaultValues(form: Pick<ResolvedForm, 'schema'>): Answers {
  const out: Answers = {}
  for (const [name, field] of Object.entries(form.schema.properties ?? {})) {
    if (field.default !== undefined && fieldTypeOf(field) !== 'calculated') out[name] = structuredClone(field.default)
  }
  return out
}

/** What a signed-in visitor's profile can fill (`x-cms.prefill.profile`). */
export type Profile = Partial<Record<'email' | 'firstname' | 'lastname' | 'fullName' | 'phone' | 'username' | 'company' | 'language', string>>

/** A site user as the session holds it, as a Profile. */
export function profileOf(user: Record<string, unknown> | null | undefined): Profile {
  if (!user) return {}
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
  const firstname = text(user.firstname) ?? text(user.firstName)
  const lastname = text(user.lastname) ?? text(user.lastName)
  const profile: Profile = {
    email: text(user.email),
    firstname,
    lastname,
    fullName: [firstname, lastname].filter(Boolean).join(' ') || undefined,
    phone: text(user.phoneNumber) ?? text(user.phone),
    username: text(user.username),
    company: text(user.company),
    language: text(user.language) ?? text(user.locale),
  }
  return Object.fromEntries(Object.entries(profile).filter(([, value]) => value !== undefined)) as Profile
}

function coerce(field: JsonSchema, type: DataFieldType | null, raw: string, profile: Profile, key?: string): unknown {
  if (type === 'fullName') {
    if (key === 'fullName' || key === 'firstname' || key === 'lastname') {
      const first = profile.firstname ?? raw.split(' ')[0]
      const last = profile.lastname ?? raw.split(' ').slice(1).join(' ')
      return { ...(first && { first }), ...(last && { last }) }
    }
    return undefined
  }
  const jsonType = Array.isArray(field.type) ? field.type[0] : field.type
  if (jsonType === 'number' || jsonType === 'integer') {
    const number = Number(raw)
    return Number.isFinite(number) ? number : undefined
  }
  if (jsonType === 'boolean') return raw === 'true' || raw === '1' || raw === 'yes'
  if (jsonType === 'array') return raw.split(',').map((part) => part.trim()).filter(Boolean)
  if (jsonType === 'string' || type === 'country' || type === 'language') return raw.slice(0, field.maxLength ?? 1000)
  return undefined
}

/**
 * Answers to fill from `x-cms.prefill`: a URL query parameter or the
 * signed-in visitor's profile. Only root fields; the server validates
 * them like any answer.
 */
export function prefillValues(form: Pick<ResolvedForm, 'schema'>, params: URLSearchParams, profile: Profile): Answers {
  const out: Answers = {}
  for (const [name, field] of Object.entries(form.schema.properties ?? {})) {
    const prefill = field['x-cms']?.prefill
    if (!prefill || typeof prefill !== 'object') continue
    const type = fieldTypeOf(field)
    let raw: string | undefined
    let key: string | undefined
    if ('param' in prefill && typeof prefill.param === 'string') raw = params.get(prefill.param) ?? undefined
    else if ('profile' in prefill && typeof prefill.profile === 'string') {
      key = prefill.profile
      raw = profile[prefill.profile as keyof Profile]
    }
    if (raw === undefined || raw === '') continue
    const value = coerce(field, type, raw, profile, key)
    if (value !== undefined) out[name] = value
  }
  return out
}

// ─── The draft (resume on reload) ────────────────────────────────────────────

export interface Draft {
  values: Answers
  /** The step the visitor was on. */
  step: number
  /** Names and sizes of uploaded files by ref (refs alone cannot show them). */
  files: Record<string, { name: string; size: number; type: string }>
  savedAt: number
}

/** One draft per form and published version: answers to an older version are not restored. */
export const draftKey = (slug: string, version: number) => `cms-form-draft:${slug}:v${version}`

/**
 * Drafts are personal data in the browser (a shared computer): dropped after
 * 2 hours (unused uploads and their tickets last as long), and on submit.
 */
export const DRAFT_MAX_AGE_MS = 2 * 60 * 60 * 1000

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

/** Answers without passwords (never written to the browser's storage). */
export function withoutSecrets(form: Pick<ResolvedForm, 'schema'>, values: Answers): Answers {
  const out: Answers = { ...values }
  for (const [name, field] of Object.entries(form.schema.properties ?? {})) {
    const type = fieldTypeOf(field)
    if (type === 'password') delete out[name]
    else if (type === 'repeater' && Array.isArray(out[name])) {
      out[name] = (out[name] as unknown[]).map((item) => (isObject(item) ? withoutSecrets({ schema: field.items ?? {} }, item) : item))
    }
  }
  return out
}

export function loadDraft(slug: string, version: number, now = Date.now()): Draft | null {
  const raw = storage()?.getItem(draftKey(slug, version))
  if (!raw) return null
  try {
    const draft = JSON.parse(raw) as Partial<Draft>
    if (!isObject(draft.values) || typeof draft.savedAt !== 'number' || now - draft.savedAt > DRAFT_MAX_AGE_MS) return null
    return { values: draft.values, step: typeof draft.step === 'number' ? draft.step : 0, files: isObject(draft.files) ? (draft.files as Draft['files']) : {}, savedAt: draft.savedAt }
  } catch {
    return null
  }
}

export function saveDraft(slug: string, version: number, draft: Draft) {
  try {
    storage()?.setItem(draftKey(slug, version), JSON.stringify(draft))
  } catch {
    // Quota or storage denied: losing the draft beats breaking the form.
  }
}

export function clearDraft(slug: string, version: number) {
  try {
    storage()?.removeItem(draftKey(slug, version))
  } catch {
    // See saveDraft.
  }
}

/** Whether the answers hold anything worth keeping (prefilled hidden values aside). */
export function hasAnswers(values: Answers): boolean {
  return Object.keys((cleanValues(values) as Answers | undefined) ?? {}).length > 0
}
