/**
 * What the contact form's server function answers, mapped from Strapi's reply
 * to POST /api/contact. Serializable, and already in words for the visitor.
 */
import { getTranslator, type Translator } from '@/lib/i18n/translate'

export interface ContactFieldError {
  path: string[]
  message: string
}

export type ContactResult =
  | { ok: true }
  | { ok: false; kind: 'validation'; message: string; fieldErrors: ContactFieldError[] }
  | { ok: false; kind: 'rate-limited'; message: string; retryAfter: number }
  | { ok: false; kind: 'error'; message: string }

export const GENERIC_CONTACT_ERROR =
  'Something went wrong and your message was not sent. Please try again in a moment.'

/** "Too many messages, try again in 7 minutes." (hours past the hour), in `t`'s language. */
export function tooManyMessages(seconds: number, t: Translator = getTranslator('en')) {
  const minutes = Math.max(1, Math.ceil(seconds / 60))
  if (minutes <= 60) return t('contact.tooManyMinutes', { count: minutes })
  return t('contact.tooManyHours', { count: Math.ceil(minutes / 60) })
}

interface StrapiErrorBody {
  error?: {
    message?: unknown
    details?: { errors?: Array<{ path?: unknown; message?: unknown }>; retryAfter?: unknown }
  }
}

function retryAfterSeconds(header: string | null, body: StrapiErrorBody | null) {
  const fromHeader = Number(header)
  if (Number.isFinite(fromHeader) && fromHeader > 0) return Math.ceil(fromHeader)
  const fromBody = Number(body?.error?.details?.retryAfter)
  if (Number.isFinite(fromBody) && fromBody > 0) return Math.ceil(fromBody)
  return 60
}

/** Strapi's status, body and Retry-After header to a ContactResult. */
export function contactResult(status: number, body: unknown, retryAfterHeader: string | null = null): ContactResult {
  if (status >= 200 && status < 300) return { ok: true }
  const error = (body ?? null) as StrapiErrorBody | null
  if (status === 429) {
    const retryAfter = retryAfterSeconds(retryAfterHeader, error)
    return { ok: false, kind: 'rate-limited', retryAfter, message: tooManyMessages(retryAfter) }
  }
  if (status === 413) {
    return {
      ok: false,
      kind: 'validation',
      message: 'Your message is too long.',
      fieldErrors: [{ path: ['message'], message: 'Your message is too long. Please shorten it.' }],
    }
  }
  if (status === 400) {
    const fieldErrors = (error?.error?.details?.errors ?? [])
      .filter((entry) => Array.isArray(entry.path) && typeof entry.message === 'string')
      .map((entry) => ({ path: (entry.path as unknown[]).map(String), message: entry.message as string }))
    return { ok: false, kind: 'validation', message: 'Please check the form.', fieldErrors }
  }
  return { ok: false, kind: 'error', message: GENERIC_CONTACT_ERROR }
}
