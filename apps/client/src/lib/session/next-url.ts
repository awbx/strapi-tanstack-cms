import { z } from 'zod'

/*
 * Where to go after signing in. Only a path on this site: absolute and
 * protocol-relative URLs (`//evil.example`, `/\evil.example`) are dropped, so
 * the redirect cannot leave the site. Invalid values become undefined.
 */
export const nextUrlSchema = z
  .string()
  .refine((value) => value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\'), 'Not a local path')
  .optional()
  .catch(undefined)

export const signInSearchSchema = z.object({ nextUrl: nextUrlSchema })

/*
 * The sign-in page's search: `?confirmed=1` is where users-permissions sends
 * a confirmed email (auth-extras sets `email_confirmation_redirection`).
 */
export const signInPageSearchSchema = signInSearchSchema.extend({
  confirmed: z.coerce.string().optional().catch(undefined),
})
