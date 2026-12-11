import type { StrapiAuthError } from '@cms/strapi-client/auth'
import type { FieldValues, UseFormReturn } from 'react-hook-form'

import { setStrapiErrors } from '@/components/forms/strapi-errors'
import { authErrorMessage } from '@/lib/auth/errors'
import type { Translator } from '@/lib/i18n/translate'

/**
 * Puts an auth error on a form: field errors of a ValidationError on their
 * fields, anything else as the form's root error, in words for the user.
 */
export function setAuthError<T extends FieldValues>(form: UseFormReturn<T, object, unknown>, error: StrapiAuthError, t: Translator) {
  if (error.error.name === 'ValidationError' && error.error.details.errors?.length) {
    setStrapiErrors(form, error)
    return
  }
  form.setError('root', { type: 'server', message: authErrorMessage(error, t) })
}
