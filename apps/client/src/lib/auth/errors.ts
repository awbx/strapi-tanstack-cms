import { authErrorCode, type StrapiAuthError } from '@cms/strapi-client/auth'
import type { AuthErrorCode } from '@cms/strapi-schemas/auth'

/** What to tell the user for each auth-extras error code. */
export const AUTH_ERROR_MESSAGES: Record<AuthErrorCode, string> = {
  ACCOUNT_EXISTS:
    'An account with this email already exists. Sign in with your existing method, then link this one from your account page.',
  INVALID_TOKEN: 'This link is invalid or has expired. Ask for a new one.',
  INVALID_CODE: 'This code is wrong or has expired.',
  TOO_MANY_ATTEMPTS: 'Too many attempts. Ask for a new code.',
  RATE_LIMITED: 'Too many requests. Wait a moment and try again.',
  SIGN_UP_DISABLED: 'There is no account for this address, and sign-up is closed.',
  ALREADY_LINKED: 'This sign-in method already belongs to another account.',
  BLOCKED: 'This account is blocked. Contact us if you think this is a mistake.',
  REAUTH_REQUIRED: 'For your security, confirm it is you again before deleting your account.',
  INVALID_PASSWORD: 'This password is not correct.',
}

/* users-permissions errors carry no code: recognised by their message. */
const STRAPI_MESSAGES: Array<[RegExp, string]> = [
  [/invalid identifier or password/i, 'Wrong email or password.'],
  [/email is not confirmed/i, 'Confirm your email address first: we sent you a link when you signed up.'],
  [/blocked/i, AUTH_ERROR_MESSAGES.BLOCKED],
  [/email or username are already taken|email already taken/i, 'An account with this email or username already exists.'],
  [/incorrect code provided/i, 'This reset link is invalid or has already been used.'],
  [/current password is invalid/i, 'Your current password is wrong.'],
  [/too many requests/i, AUTH_ERROR_MESSAGES.RATE_LIMITED],
]

/** A message for the user from any auth error. */
export function authErrorMessage(error: StrapiAuthError | null | undefined, fallback = 'Something went wrong. Try again.') {
  if (!error) return fallback
  const code = authErrorCode(error)
  if (code) return AUTH_ERROR_MESSAGES[code]
  if (error.error.status === 429) return AUTH_ERROR_MESSAGES.RATE_LIMITED
  const message = error.error.message ?? ''
  for (const [pattern, text] of STRAPI_MESSAGES) if (pattern.test(message)) return text
  if (error.error.status >= 500) return fallback
  return message || fallback
}
