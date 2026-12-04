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
