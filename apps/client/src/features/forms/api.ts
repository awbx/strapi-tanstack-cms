/**
 * The form builder's public API (`/api/forms/*`, packages/forms/SPEC.md §11)
 * for the site: the form for a locale (SSR and browser, through `$api`'s
 * fetch client), the options of a collection field, uploads with progress,
 * the "started" signal and the submission.
 *
 * Refusals become `FormApiError` with Strapi's `details.code`
 * (`FORM_ERROR_CODES`: NOT_FOUND, AUTH_REQUIRED, CLOSED, FULL, VALIDATION…).
 */
import type { ResolvedForm } from '@cms/forms'
import type { FormErrorCode, PublicForm, SuccessAction } from '@cms/strapi-schemas/forms'
import { queryOptions } from '@tanstack/react-query'

import { fetchClient } from '@/lib/api'

/** The public form with its definition typed as `@cms/forms` reads it. */
export type SiteForm = Omit<PublicForm, 'form'> & { form: ResolvedForm }

export interface FieldIssue {
  path: string[]
  message: string
}

export class FormApiError extends Error {
  override name = 'FormApiError'
  constructor(
    message: string,
    readonly status: number,
    readonly code: FormErrorCode | 'NETWORK' | 'UNKNOWN',
    readonly errors: FieldIssue[] = [],
    readonly retryAfter?: number,
  ) {
    super(message)
  }
}

/** A Strapi error body (or anything else) as a FormApiError. */
export function toFormError(status: number, body: unknown): FormApiError {
  const error = (body as { error?: { message?: string; details?: { code?: string; errors?: FieldIssue[]; retryAfter?: number } } } | null)?.error
  const code = (error?.details?.code as FormErrorCode | undefined) ?? (status === 404 ? 'NOT_FOUND' : status === 0 ? 'NETWORK' : 'UNKNOWN')
  const errors = Array.isArray(error?.details?.errors) ? error.details.errors.filter((issue) => Array.isArray(issue?.path)) : []
  return new FormApiError(error?.message ?? `Request failed (${status})`, status, code, errors, error?.details?.retryAfter)
}

const query = (locale?: string, token?: string) => ({ ...(locale && { locale }), ...(token && { token }) })

export const formQueries = {
  /** The form as `locale` shows it; `token` for an unlisted form's secret link. */
  bySlug: (slug: string, locale?: string, token?: string) =>
    queryOptions({
      queryKey: ['forms', 'form', slug, locale ?? null, token ?? null],
      queryFn: async (): Promise<SiteForm> => {
        const { data, error, response } = await fetchClient.GET('/forms/{slug}', { params: { path: { slug }, query: query(locale, token) } })
        if (!data) throw toFormError(response.status, error)
        return data.data as unknown as SiteForm
      },
    }),

  /** The options of a `collection` field (published entries of its source), searched with `q`. */
  options: (slug: string, field: string, locale?: string, q?: string, token?: string) =>
    queryOptions({
      queryKey: ['forms', 'options', slug, field, locale ?? null, q ?? '', token ?? null],
      queryFn: async () => {
        const { data, error, response } = await fetchClient.GET('/forms/{slug}/options/{field}', {
          params: { path: { slug, field }, query: { ...query(locale, token), ...(q && { q }) } },
        })
        if (!data) throw toFormError(response.status, error)
        return data.data
      },
      staleTime: 60_000,
    }),
}

/** The browser's way to Strapi (the BFF proxy, lib/session). */
const BROWSER_API = '/api/strapi'

export interface UploadedFile {
  ref: string
  name: string
  size: number
  type: string
}

/**
 * Uploads one file for `field` (`cv`, `attendees.0.photo` is sent as the
 * field path `attendees.photo`), reporting progress (0–1). XHR, since fetch
 * cannot report upload progress.
 */
export function uploadFormFile(
  slug: string,
  input: { field: string; file: Blob; name: string; token?: string; locale?: string; uploadToken?: string },
  { onProgress, signal }: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<UploadedFile> {
  return new Promise((resolve, reject) => {
    const body = new FormData()
    body.append('field', input.field)
    if (input.token) body.append('token', input.token)
    if (input.uploadToken) body.append('uploadToken', input.uploadToken)
    body.append('file', input.file, input.name)
    const xhr = new XMLHttpRequest()
    const search = input.locale ? `?locale=${encodeURIComponent(input.locale)}` : ''
    xhr.open('POST', `${BROWSER_API}/forms/${encodeURIComponent(slug)}/files${search}`)
    xhr.setRequestHeader('accept', 'application/json')
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total)
    }
    xhr.onload = () => {
      let json: unknown = null
      try {
        json = JSON.parse(xhr.responseText)
      } catch {
        // not JSON: reported below
      }
      if (xhr.status === 201 && json && typeof json === 'object' && 'data' in json) resolve((json as { data: UploadedFile }).data)
      else reject(toFormError(xhr.status, json))
    }
    xhr.onerror = () => reject(toFormError(0, null))
    xhr.onabort = () => reject(new FormApiError('Upload cancelled', 0, 'NETWORK'))
    signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(body)
  })
}

export interface UploadTicket {
  uploadToken: string
  /** ms since the epoch */
  expiresAt: number
}

/**
 * "Someone started filling this form" (the completion rate). Answers the
 * ticket file uploads need (for this visitor, a couple of hours), or null
 * (form not open, network). Never throws.
 */
export async function startForm(slug: string, token?: string): Promise<UploadTicket | null> {
  try {
    const { data } = await fetchClient.POST('/forms/{slug}/start', { params: { path: { slug } }, body: token ? { token } : {} })
    const ticket = data?.data
    if (!ticket?.uploadToken) return null
    const expiresAt = ticket.uploadTokenExpiresAt ? Date.parse(ticket.uploadTokenExpiresAt) : Date.now() + 3600_000
    return { uploadToken: ticket.uploadToken, expiresAt }
  } catch {
    return null
  }
}

export interface SubmissionInput {
  answers: Record<string, unknown>
  locale: string
  version: number
  token?: string
  website: string
  elapsedMs: number
  sourcePage?: string
  turnstileToken?: string
}

/** Sends the answers; the success action (texts piped by the server) or a FormApiError. */
export async function submitForm(slug: string, input: SubmissionInput): Promise<{ id: string; success: SuccessAction }> {
  let result
  try {
    result = await fetchClient.POST('/forms/{slug}/submissions', { params: { path: { slug } }, body: input })
  } catch {
    throw toFormError(0, null)
  }
  const { data, error, response } = result
  if (!data) {
    const failure = toFormError(response.status, error)
    const retry = Number(response.headers.get('retry-after'))
    if (!failure.retryAfter && Number.isFinite(retry) && retry > 0) return Promise.reject(new FormApiError(failure.message, failure.status, failure.code, failure.errors, retry))
    throw failure
  }
  return data.data
}
