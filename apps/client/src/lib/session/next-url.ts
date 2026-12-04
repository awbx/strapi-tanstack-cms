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
