import type { FieldPath, FieldValues, UseFormReturn } from 'react-hook-form'
import { getTranslator } from '@/lib/i18n/translate'

/*
 * Strapi's error body: `{ data: null, error: { status, name, message, details } }`.
 * A ValidationError lists its field errors in `details.errors[]`, each with a
 * `path` (['email'], ['address', 'city']).
 */
interface StrapiErrorBody {
  error?: {
    name?: string
    message?: string
    details?: { errors?: { path?: (string | number)[]; message?: string }[] }
  }
}

/**
 * Puts a Strapi error on the form: each ValidationError entry on its field,
 * the rest (and entries for fields the form does not have) on the root error
 * SuperForm shows. Returns whether anything was set.
 */
export function setStrapiErrors<T extends FieldValues>(
  form: UseFormReturn<T, object, unknown>,
  body: unknown,
  fallback = getTranslator('en')('forms.error'),
) {
  const error = (body as StrapiErrorBody | null)?.error
  if (!error) {
    form.setError('root', { type: 'server', message: fallback })
    return false
  }

  const fields = new Set(Object.keys(form.getValues()))
  let unmatched: string | undefined
  for (const entry of error.details?.errors ?? []) {
    const path = entry.path?.join('.')
    if (path && fields.has(String(entry.path?.[0]))) {
      form.setError(path as FieldPath<T>, { type: 'server', message: entry.message ?? error.message })
    } else {
      unmatched ??= entry.message
    }
  }
  if (!error.details?.errors?.length || unmatched) {
    form.setError('root', { type: 'server', message: unmatched ?? error.message ?? fallback })
  }
  return true
}
