import { AUTH_FEATURES } from '@cms/shared'
import { createIsomorphicFn } from '@tanstack/react-start'

import { parseCookies } from '@/lib/session/cookies'
import { nextUrlSchema } from '@/lib/session/next-url'

/*
 * "Complete your profile": who is sent there, and how they get out.
 *
 * A signed-in user whose profile has no `profileCompletedAt` (Strapi sets it
 * when the last step is submitted) is sent to COMPLETE_PROFILE_PATH, with
 * where they were going as `nextUrl`, by the `_protected` guard and after
 * every sign-in (useAfterSignIn). Not while they are on that page already.
 *
 * "Skip for now" writes PROFILE_SKIP_COOKIE: a session cookie (no Max-Age, so
 * the browser drops it when it closes) holding the user's id. While it names
 * the signed-in user, nobody is sent to the page; the next browser session
 * asks again, and another account signing in on the same browser is still
 * asked. Not httpOnly: the browser sets it, and it only ever skips a prompt.
 */

export const COMPLETE_PROFILE_PATH = '/account/complete-profile'
export const PROFILE_SKIP_COOKIE = 'cms_profile_skip'

interface ProfileUser {
  id: number
  profileCompletedAt?: string | null
}

export function isProfileComplete(user: Pick<ProfileUser, 'profileCompletedAt'>) {
  return Boolean(user.profileCompletedAt)
}

/** The path part of a local href (`/a?b#c` -> `/a`). */
function pathnameOf(href: string) {
  return href.replace(/[?#].*$/, '').replace(/\/+$/, '') || '/'
}

/**
 * Where to send `user` instead of `href`, or null to let them through.
 * `skippedFor` is the user id in the skip cookie, if any.
 */
export function profileRedirect(
  user: ProfileUser | null | undefined,
  href: string,
  skippedFor: string | undefined,
  enabled: boolean = AUTH_FEATURES.enabled,
): { to: typeof COMPLETE_PROFILE_PATH; search: { nextUrl?: string } } | null {
  if (!enabled || !user || isProfileComplete(user)) return null
  if (skippedFor !== undefined && skippedFor === String(user.id)) return null
  if (pathnameOf(href) === COMPLETE_PROFILE_PATH) return null
  const nextUrl = nextUrlSchema.parse(href)
  return { to: COMPLETE_PROFILE_PATH, search: nextUrl ? { nextUrl } : {} }
}

/** The user id "Skip for now" was pressed for in this browser session. Server: the request's cookie. */
export const profileSkippedFor = createIsomorphicFn()
  .server(async (): Promise<string | undefined> => {
    const { getCookie } = await import('@tanstack/react-start/server')
    return getCookie(PROFILE_SKIP_COOKIE) || undefined
  })
  .client(async (): Promise<string | undefined> => parseCookies(document.cookie).get(PROFILE_SKIP_COOKIE) || undefined)

/** "Skip for now": no more prompts for this user until the browser closes. */
export function skipProfileForSession(userId: number) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${PROFILE_SKIP_COOKIE}=${userId}; Path=/; SameSite=Lax${secure}`
}

/** The required and optional parts of the profile, for progress on the account page. */
export function profileProgress(user: Partial<Record<string, unknown>>) {
  const parts = [
    { id: 'about', done: Boolean(user.firstName && user.lastName) },
    { id: 'work', done: Boolean(user.jobTitle || user.company || user.teamSize) },
    { id: 'preferences', done: Boolean(user.language) },
  ] as const
  const done = parts.filter((part) => part.done).length
  return { parts, done, total: parts.length, percent: Math.round((done / parts.length) * 100) }
}
