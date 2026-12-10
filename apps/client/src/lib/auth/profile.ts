import { AUTH_FEATURES } from '@cms/shared'
import { PROFILE_LANGUAGES, profileAboutSchema, type ProfileFields, type ProfileLanguage } from '@cms/strapi-schemas/auth'
import { z } from 'zod'

import { nextUrlSchema, signInSearchSchema } from '@/lib/session/next-url'

/*
 * "Complete your profile": who is sent there, which step they land on, and
 * how they get out. Isomorphic and framework-free: the server functions
 * (./profile.server.ts) and the routes share it.
 *
 * A signed-in user whose profile has no `profileCompletedAt` (Strapi sets it
 * when the last step is submitted) is sent to COMPLETE_PROFILE_PATH, with
 * where they were going as `nextUrl`, by the `_protected` guard and after
 * every sign-in (`afterSignInTargetFn`, decided on the server). Not while
 * they are on that page already.
 *
 * "Skip for now" is a server function that writes PROFILE_SKIP_COOKIE:
 * httpOnly, a session cookie (no Max-Age, so the browser drops it when it
 * closes) holding the user's id. While it names the signed-in user, nobody is
 * sent to the page; the next browser session asks again, and another account
 * signing in on the same browser is still asked. No script reads it: the
 * server hands its value to the router's root context (`profileSkippedFor`).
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

export type ProfileRedirect = { to: typeof COMPLETE_PROFILE_PATH; search: { nextUrl?: string } }

/**
 * Where to send `user` instead of `href`, or null to let them through.
 * `skippedFor` is the user id in the skip cookie, if any.
 */
export function profileRedirect(
  user: ProfileUser | null | undefined,
  href: string,
  skippedFor: string | null | undefined,
  enabled: boolean = AUTH_FEATURES.enabled,
): ProfileRedirect | null {
  if (!enabled || !user || isProfileComplete(user)) return null
  if (skippedFor != null && skippedFor === String(user.id)) return null
  if (pathnameOf(href) === COMPLETE_PROFILE_PATH) return null
  const nextUrl = nextUrlSchema.parse(href)
  return { to: COMPLETE_PROFILE_PATH, search: nextUrl ? { nextUrl } : {} }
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

// ─── The steps ────────────────────────────────────────────────────────────────

export const PROFILE_STEP_IDS = ['about', 'work', 'preferences', 'review'] as const
export type ProfileStepId = (typeof PROFILE_STEP_IDS)[number]

/** `?step=` of the page: one of the steps, anything else dropped. */
export const profileStepSchema = z.enum(PROFILE_STEP_IDS).optional().catch(undefined)

/**
 * The page's search: where to go afterwards, the step, and `edit` when the
 * review sent the user back to a step (its submit then returns to the review).
 */
export const completeProfileSearchSchema = signInSearchSchema.extend({
  step: profileStepSchema,
  edit: z.boolean().optional().catch(undefined),
})
export type CompleteProfileSearch = z.infer<typeof completeProfileSearchSchema>

/** A step and its fields as the page sends them (the server checks the fields against the step's schema). */
export const profileStepInputSchema = z.object({
  step: z.enum(PROFILE_STEP_IDS),
  values: z.record(z.string(), z.unknown()).optional(),
})
export type ProfileStepInput = z.infer<typeof profileStepInputSchema>

/** `{ nextUrl }` of the skip and after-sign-in server functions (checked as a local path by the server). */
export const nextUrlInputSchema = z.object({ nextUrl: z.string().max(2000).optional() })

type SavedProfile = ProfileFields & { username?: string | null }

/**
 * What the saved profile has answered, per step. About: a valid name and
 * username. Work is optional: answered once anything is filled in, or once
 * the user has gone past it (preferences saved). Preferences: a language.
 */
export function savedSteps(user: SavedProfile): Record<Exclude<ProfileStepId, 'review'>, boolean> {
  const about = profileAboutSchema.safeParse({
    firstName: user.firstName ?? undefined,
    lastName: user.lastName ?? undefined,
    username: user.username ?? undefined,
  }).success
  const preferences = Boolean(user.language)
  return { about, work: Boolean(user.jobTitle || user.company || user.teamSize) || preferences, preferences }
}

/** The furthest step the user may open: about first, then the rest; the review once every required step is saved. */
export function reachableProfileStep(user: SavedProfile): ProfileStepId {
  const saved = savedSteps(user)
  if (!saved.about) return 'about'
  return saved.preferences ? 'review' : 'preferences'
}

/** Where the page starts without `?step=`: the first step the saved profile has not answered, else the review. */
export function firstIncompleteStep(user: SavedProfile): ProfileStepId {
  const saved = savedSteps(user)
  return (['about', 'work', 'preferences'] as const).find((id) => !saved[id]) ?? 'review'
}

/** The step to show for `requested`: itself when reachable, else the first incomplete one. */
export function resolveProfileStep(user: SavedProfile, requested: ProfileStepId | undefined): ProfileStepId {
  const fallback = firstIncompleteStep(user)
  if (!requested) return fallback
  const reachable = PROFILE_STEP_IDS.indexOf(reachableProfileStep(user))
  return PROFILE_STEP_IDS.indexOf(requested) <= reachable ? requested : fallback
}

/** The step after `step` (the review's is itself). */
export function nextProfileStep(step: ProfileStepId): ProfileStepId {
  return PROFILE_STEP_IDS[Math.min(PROFILE_STEP_IDS.indexOf(step) + 1, PROFILE_STEP_IDS.length - 1)]!
}

export function previousProfileStep(step: ProfileStepId): ProfileStepId {
  return PROFILE_STEP_IDS[Math.max(PROFILE_STEP_IDS.indexOf(step) - 1, 0)]!
}

/** The site locale closest to an Accept-Language header (`fr-CA,fr;q=0.9,en;q=0.8`), English otherwise. */
export function languageFromAcceptLanguage(header: string | null | undefined): ProfileLanguage {
  const ranked = (header ?? '')
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';')
      const q = Number(params.find((p) => p.trim().startsWith('q='))?.trim().slice(2) ?? 1)
      return { language: tag.slice(0, 2).toLowerCase(), q: Number.isFinite(q) ? q : 0, index }
    })
    .filter((entry) => entry.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index)
  const match = ranked.find((entry) => (PROFILE_LANGUAGES as readonly string[]).includes(entry.language))
  return (match?.language as ProfileLanguage | undefined) ?? 'en'
}
