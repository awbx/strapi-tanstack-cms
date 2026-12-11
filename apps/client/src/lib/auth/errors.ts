import { authErrorCode, type StrapiAuthError } from '@cms/strapi-client/auth'
import { AUTH_ERROR_CODES, type AuthErrorCode } from '@cms/strapi-schemas/auth'

import { getTranslator, type MessageKey, type Translator } from '@/lib/i18n/translate'

/** What to tell the user for each auth-extras error code, in `t`'s language. */
export function authErrorMessages(t: Translator): Record<AuthErrorCode, string> {
  return Object.fromEntries(Object.values(AUTH_ERROR_CODES).map((code) => [code, t(`auth.errors.${code}`)])) as Record<AuthErrorCode, string>
}

/** English (the API's and the tests' reference). */
export const AUTH_ERROR_MESSAGES = authErrorMessages(getTranslator('en'))

/* users-permissions errors carry no code: recognised by their message. */
const STRAPI_MESSAGES: Array<[RegExp, MessageKey]> = [
  [/invalid identifier or password/i, 'auth.errors.wrongPassword'],
  [/email is not confirmed/i, 'auth.errors.notConfirmed'],
  [/blocked/i, 'auth.errors.BLOCKED'],
  [/email or username are already taken|email already taken/i, 'auth.errors.taken'],
  [/incorrect code provided/i, 'auth.errors.resetUsed'],
  [/current password is invalid/i, 'auth.errors.currentWrong'],
  [/too many requests/i, 'auth.errors.RATE_LIMITED'],
]

/** A message for the user from any auth error, in `t`'s language (English by default). */
export function authErrorMessage(error: StrapiAuthError | null | undefined, t: Translator = getTranslator('en'), fallback = t('auth.errors.generic')) {
  if (!error) return fallback
  const translate = t as unknown as (key: MessageKey) => string
  const code = authErrorCode(error)
  if (code) return translate(`auth.errors.${code}`)
  if (error.error.status === 429) return t('auth.errors.RATE_LIMITED')
  const message = error.error.message ?? ''
  for (const [pattern, key] of STRAPI_MESSAGES) if (pattern.test(message)) return translate(key)
  if (error.error.status >= 500) return fallback
  // Strapi's own sentence: a schema msgid when it is one.
  return message ? t.message(message) : fallback
}
