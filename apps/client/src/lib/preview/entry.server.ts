import '@tanstack/react-start/server-only'

import { signPreviewGrant, verifyPreviewGrant } from '@cms/shared/preview'
import { z } from 'zod'

import { isSecureRequest, parseCookies, serializeCookie, type CookieOptions } from '@/lib/session/cookies'

import { isLocalPath, PREVIEW_COOKIE, PREVIEW_TTL_SECONDS, type PreviewState } from './preview'

/*
 * The preview entry and exit (server routes /api/preview, /api/preview/exit)
 * and the preview cookie. Framework-free: Request in, Response out.
 */

const localPath = z.string().max(2048).refine(isLocalPath, 'Not a local path')
const locale = z.string().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/)
const status = z.enum(['draft', 'published'])

/** The admin's signed preview URL (see @cms/shared/preview `previewEntryUrl`). */
const entrySchema = z.object({
  path: localPath,
  status,
  locale: locale.optional(),
  expires: z.coerce.number().int(),
  signature: z.string().min(1).max(128),
})

/*
 * Inside Strapi's admin the site is a (possibly cross-site) iframe, where a
 * SameSite=Lax cookie is not sent: SameSite=None, which needs Secure, and
 * Partitioned so browsers blocking third-party cookies keep it for that
 * frame. Plain-http localhost cannot have Secure cookies; there the admin
 * (localhost:1337) and the site (localhost:3000) are the same site, so Lax
 * works.
 */
export function previewCookieOptions(secure: boolean, maxAge: number): CookieOptions {
  return secure
    ? { httpOnly: true, secure: true, sameSite: 'none', partitioned: true, path: '/', maxAge }
    : { httpOnly: true, secure: false, sameSite: 'lax', path: '/', maxAge }
}

/* The cookie's value: `status.locale.expires.signature`, signed for the session (not an entry). */
async function sessionCookieValue(secret: string, state: PreviewState, now: number) {
  const expires = Math.floor(now / 1000) + PREVIEW_TTL_SECONDS
  const signature = await signPreviewGrant(secret, { purpose: 'session', path: '*', ...state, expires })
  return [state.status, state.locale ?? '', expires, signature].join('.')
}

/** Preview mode from the cookie's value, or null when absent, forged or expired. */
export async function readPreviewCookie(value: string | undefined, secret: string | undefined, now = Date.now()): Promise<PreviewState | null> {
  if (!value || !secret) return null
  const [rawStatus, rawLocale, rawExpires, signature, ...rest] = value.split('.')
  if (rest.length || !signature) return null
  const parsed = z
    .object({ status, locale: locale.optional(), expires: z.coerce.number().int() })
    .safeParse({ status: rawStatus, locale: rawLocale || undefined, expires: rawExpires })
  if (!parsed.success) return null
  const { expires, ...state } = parsed.data
  const valid = await verifyPreviewGrant(secret, { purpose: 'session', path: '*', ...state, expires }, signature, now)
  return valid ? state : null
}

/** Preview mode of a request (its Cookie header). */
export function previewFromRequest(request: Request, secret: string | undefined, now = Date.now()) {
  return readPreviewCookie(parseCookies(request.headers.get('cookie')).get(PREVIEW_COOKIE), secret, now)
}

const noStore = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }

function text(status: number, body: string) {
  return new Response(body, { status, headers: { ...noStore, 'content-type': 'text/plain; charset=utf-8' } })
}

function redirect(location: string, setCookie: string) {
  return new Response(null, { status: 302, headers: { ...noStore, location, 'set-cookie': setCookie } })
}

/**
 * GET /api/preview: checks the admin's signature, sets the preview cookie
 * and redirects to the page. The signature, not the secret, is in the URL.
 */
export async function previewEntry(request: Request, { secret, now = Date.now() }: { secret: string | undefined; now?: number }) {
  if (!secret) return text(404, 'Preview is not configured on this site.')
  const url = new URL(request.url)
  const parsed = entrySchema.safeParse(Object.fromEntries(url.searchParams))
  if (!parsed.success) return text(400, 'Invalid preview link.')
  const { signature, expires, ...grant } = parsed.data
  const valid = await verifyPreviewGrant(secret, { purpose: 'entry', ...grant, expires }, signature, now)
  if (!valid) return text(401, 'This preview link is invalid or has expired. Open the preview again from Strapi.')

  const state: PreviewState = { status: grant.status, ...(grant.locale ? { locale: grant.locale } : {}) }
  const cookie = serializeCookie(
    PREVIEW_COOKIE,
    await sessionCookieValue(secret, state, now),
    previewCookieOptions(isSecureRequest(url), PREVIEW_TTL_SECONDS),
  )
  return redirect(grant.path, cookie)
}

/** GET /api/preview/exit?path=…: clears the preview cookie, back to the page (or home). */
export function previewExit(request: Request) {
  const url = new URL(request.url)
  const parsed = localPath.safeParse(url.searchParams.get('path'))
  const cookie = serializeCookie(PREVIEW_COOKIE, '', previewCookieOptions(isSecureRequest(url), 0))
  return redirect(parsed.success ? parsed.data : '/', cookie)
}
