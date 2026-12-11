import {
  changePasswordSchema,
  magicLinkVerifySchema,
  oauthCallbackSchema,
  phoneVerifySchema,
  resetPasswordSchema,
  signInEmailSchema,
  signUpEmailSchema,
} from '@cms/strapi-schemas/auth'
import type { AuthResult } from '@cms/strapi-client/auth'
import type { AuthErrorCode } from '@cms/strapi-schemas/auth'
import { createServerFn } from '@tanstack/react-start'

import { nextUrlInputSchema, profileStepInputSchema } from './profile'

/*
 * Token-issuing auth calls as server functions: Strapi is called from the
 * Start server, the tokens land in httpOnly cookies, the browser gets the
 * user only. The BFF proxy refuses these routes on purpose.
 *
 * Inputs are validated by the same zod schemas as the forms (and again in
 * the actions). Expected failures come back as `{ data: null, error }`.
 */

const actions = async () => (await import('./request-actions.server')).requestAuthActions()

/** A Strapi error as it crosses the wire: only what the UI reads, all of it serializable. */
export interface WireAuthError {
  data: null
  error: {
    status: number
    name: string
    message: string
    details: { code?: AuthErrorCode; errors?: { path: string[]; message: string; name: string }[] }
  }
}
export type WireAuthResult<T> = { data: T; error: null } | { data: null; error: WireAuthError }

/** Narrows an action's result to what a server function may return. */
export function toWire<T>(result: AuthResult<T>): WireAuthResult<T> {
  if (!result.error) return result
  const { status, name, message, details } = result.error.error
  return {
    data: null,
    error: {
      data: null,
      error: {
        status,
        name,
        message,
        details: {
          ...(details.code ? { code: details.code } : {}),
          ...(details.errors
            ? { errors: details.errors.map((e) => ({ path: e.path.map(String), message: e.message, name: e.name })) }
            : {}),
        },
      },
    },
  }
}

export const signInEmailFn = createServerFn({ method: 'POST' })
  .validator(signInEmailSchema)
  .handler(async ({ data }) => toWire(await (await actions()).signInEmail(data)))

export const signUpEmailFn = createServerFn({ method: 'POST' })
  .validator(signUpEmailSchema)
  .handler(async ({ data }) => toWire(await (await actions()).signUpEmail(data)))

export const resetPasswordFn = createServerFn({ method: 'POST' })
  .validator(resetPasswordSchema)
  .handler(async ({ data }) => toWire(await (await actions()).resetPassword(data)))

export const changePasswordFn = createServerFn({ method: 'POST' })
  .validator(changePasswordSchema)
  .handler(async ({ data }) => toWire(await (await actions()).changePassword(data)))

export const magicLinkVerifyFn = createServerFn({ method: 'POST' })
  .validator(magicLinkVerifySchema)
  .handler(async ({ data }) => toWire(await (await actions()).magicLinkVerify(data)))

export const phoneVerifyFn = createServerFn({ method: 'POST' })
  .validator(phoneVerifySchema)
  .handler(async ({ data }) => toWire(await (await actions()).phoneVerify(data)))

export const socialCallbackFn = createServerFn({ method: 'POST' })
  .validator(oauthCallbackSchema)
  .handler(async ({ data }) => toWire(await (await actions()).socialCallback(data)))

export const signOutFn = createServerFn({ method: 'POST' }).handler(async () => toWire(await (await actions()).signOut()))

/** Deletes the signed-in account (GDPR erasure) and clears the session cookies. */
export const deleteAccountFn = createServerFn({ method: 'POST' }).handler(async () => toWire(await (await actions()).deleteAccount()))

// ─── Complete your profile ────────────────────────────────────────────────────

const profileActions = async () => (await import('./request-actions.server')).requestProfileActions()

/** The saved profile (fresh from Strapi), the language a new one starts with, and the skip cookie: the page's loader. */
export const profileStateFn = createServerFn({ method: 'GET' }).handler(async () => (await profileActions()).state())

/** The skip cookie's user id (httpOnly: no script reads it), for the router's root context in the browser. */
export const profileSkippedForFn = createServerFn({ method: 'GET' }).handler(async () => (await profileActions()).skippedFor())

/** Saves one step of the profile to Strapi as the signed-in user; field errors come back like Strapi's. */
export const saveProfileStepFn = createServerFn({ method: 'POST' })
  .validator(profileStepInputSchema)
  .handler(async ({ data }) => toWire(await (await profileActions()).saveStep(data)))

/** "Skip for now": sets the httpOnly skip cookie for the signed-in user, answers where to go. */
export const skipProfileFn = createServerFn({ method: 'POST' })
  .validator(nextUrlInputSchema)
  .handler(async ({ data }) => toWire(await (await profileActions()).skip(data)))

/** Where to go right after a sign-in: `nextUrl`, or the complete-profile page first. */
export const afterSignInTargetFn = createServerFn({ method: 'POST' })
  .validator(nextUrlInputSchema)
  .handler(async ({ data }) => (await profileActions()).afterSignInTarget(data))
