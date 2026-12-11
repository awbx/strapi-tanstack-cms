/**
 * A zod schema as a react-hook-form resolver, with its messages in the
 * page's language:
 *
 * - zod's own messages (no message written in the schema: `z.email()`,
 *   `.min(8)`) come from the catalogs' `validation.*` by issue code;
 * - the schemas' written messages (English msgids, shared with Strapi) are
 *   translated by `t.message()` (lib/i18n/messages/schema.ts).
 *
 * The form's error components translate msgids too (Strapi's answers set
 * with `setError`), so both paths end in the visitor's language.
 */
import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo } from 'react'
import type { FieldErrors, FieldValues, Resolver } from 'react-hook-form'
import type { z } from 'zod'

import type { Translator } from '@/lib/i18n/translate'
import { useT } from '@/lib/i18n/use-t'

/** The parts of a zod issue the messages read. */
interface Issue {
  code?: string
  origin?: string
  minimum?: number | bigint
  maximum?: number | bigint
  format?: string
  input?: unknown
}

/** zod's message for an issue the schema wrote none for, in the page's language. */
export function zodIssueMessage(issue: Issue, t: Translator): string {
  const min = Number(issue.minimum ?? 0)
  const max = Number(issue.maximum ?? 0)
  switch (issue.code) {
    case 'too_small':
      if (issue.origin === 'string') return min <= 1 ? t('validation.required') : t('validation.minLength', { count: min })
      if (issue.origin === 'array' || issue.origin === 'set') return t('validation.minItems', { count: min })
      return t('validation.minNumber', { min })
    case 'too_big':
      if (issue.origin === 'string') return t('validation.maxLength', { count: max })
      if (issue.origin === 'array' || issue.origin === 'set') return t('validation.maxItems', { count: max })
      return t('validation.maxNumber', { max })
    case 'invalid_format':
      return issue.format === 'email' ? t('validation.email') : t('validation.invalid')
    case 'invalid_type':
      return issue.input === undefined || issue.input === null || issue.input === '' ? t('validation.required') : t('validation.invalid')
    case 'invalid_value':
      return t('validation.choose')
    default:
      return t('validation.invalid')
  }
}

/** Every `message` in react-hook-form's (nested) errors through `t.message`. */
export function translateErrors<T extends FieldValues>(errors: FieldErrors<T>, t: Translator): FieldErrors<T> {
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return
    for (const [key, value] of Object.entries(node)) {
      if (key === 'ref') continue
      if (key === 'message' && typeof value === 'string') (node as Record<string, unknown>).message = t.message(value)
      else walk(value)
    }
  }
  walk(errors)
  return errors
}

/** The resolver for `schema`, in the page's language (`t`). */
export function localizedResolver<I extends FieldValues, O = I>(schema: z.ZodType<O, I>, t: Translator): Resolver<I, object, O> {
  const base = zodResolver(schema as never, { error: (issue: Issue) => zodIssueMessage(issue, t) } as never) as unknown as Resolver<I, object, O>
  return async (values, context, options) => {
    const result = await base(values, context, options)
    translateErrors(result.errors, t)
    return result
  }
}

/** `localizedResolver` for a component: the page's translator, one resolver per schema and language. */
export function useSchemaResolver<I extends FieldValues, O = I>(schema: z.ZodType<O, I>): Resolver<I, object, O> {
  const t = useT()
  return useMemo(() => localizedResolver(schema, t), [schema, t])
}
