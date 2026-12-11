import { z } from 'zod'

/*
 * Where to go after signing in. Only a path on this site: absolute and
 * protocol-relative URLs (`//evil.example`, `/\evil.example`) are dropped, so
 * the redirect cannot leave the site; so is any backslash or control
 * character (browsers drop tabs and newlines from URLs: `/\t/evil.example`
 * is `//evil.example`). Invalid values become undefined.
 */
// eslint-disable-next-line no-control-regex
const UNSAFE_IN_PATH = /[\\\u0000-\u001f\u007f-\u009f\u2028\u2029]/

export function isLocalPath(value: string) {
  return value.startsWith('/') && !value.startsWith('//') && !UNSAFE_IN_PATH.test(value)
}

export const nextUrlSchema = z.string().refine(isLocalPath, 'Not a local path').optional().catch(undefined)

export const signInSearchSchema = z.object({ nextUrl: nextUrlSchema })

/*
 * The sign-in page's search: `?confirmed=1` is where users-permissions sends
 * a confirmed email (auth-extras sets `email_confirmation_redirection`).
 */
export const signInPageSearchSchema = signInSearchSchema.extend({
  confirmed: z.coerce.string().optional().catch(undefined),
})
