import '@tanstack/react-start/server-only'

import { fail, ok, toSessionUser, validationError, type AuthResult, type SessionUser } from '@cms/strapi-client/auth'
import {
  profileAboutSchema,
  profilePreferencesSchema,
  profileWorkSchema,
  type ProfileLanguage,
  type ProfileUpdate,
} from '@cms/strapi-schemas/auth'
import { cookieOptions, isSecureRequest } from '@/lib/session/cookies'
import { nextUrlSchema } from '@/lib/session/next-url'

import { DEFAULT_SIGNED_IN_PATH } from './features'
import {
  COMPLETE_PROFILE_PATH,
  languageFromAcceptLanguage,
  nextUrlInputSchema,
  profileRedirect,
  profileStepInputSchema,
  type ProfileStepId,
} from './profile'

/*
 * The "complete your profile" flow on the Start server: the saved profile
 * for the page's loader, a step saved to Strapi (`PUT /api/auth/profile` as
 * the signed-in user), "Skip for now" (the httpOnly skip cookie) and where a
 * fresh sign-in goes. Framework-free like ./actions.server.ts (the request
 * binding is in ./request-actions.server.ts), so tests drive it with a mock
 * Strapi. Inputs are parsed here: a server function is a public endpoint.
 */

export interface ProfileActionDeps {
  /** fetch() as the signed-in user (Bearer from the cookies, refreshed); `path` below Strapi's origin. */
  fetchAsUser(path: string, init: RequestInit): Promise<Response>
  hasSession(): boolean
  /** The skip cookie's value (a user id), if any. */
  readSkipCookie(): string | undefined
  /** Writes the skip cookie: httpOnly, SameSite=Lax, Secure on https, no Max-Age. */
  writeSkipCookie(userId: string): void
  /** The request's Accept-Language, for the language a new profile starts with. */
  acceptLanguage(): string | undefined
  /** Whether end-user auth is on (`AUTH_FEATURES.enabled` unless given). */
  authEnabled?: boolean
}

const STEP_SCHEMAS = { about: profileAboutSchema, work: profileWorkSchema, preferences: profilePreferencesSchema } as const

/** What the page renders: the user as Strapi has them now, and the language a new profile starts with. */
export interface ProfileState {
  user: SessionUser | null
  language: ProfileLanguage
  /** The skip cookie's user id, for the router's root context. */
  skippedFor: string | null
}

/**
 * The skip cookie's attributes for a request to `url`: httpOnly, SameSite=Lax,
 * Path=/, Secure except plain http on a local dev host, and no Max-Age (a
 * session cookie: the next browser session asks again).
 */
export function skipCookieOptions(url: string | URL) {
  return cookieOptions(isSecureRequest(url))
}

export type AfterSignInTarget = { to: typeof COMPLETE_PROFILE_PATH; search: { nextUrl?: string } } | { href: string }

export function createProfileActions(deps: ProfileActionDeps) {
  /** `GET /api/auth/me` as the current user, or null without a (valid) session. */
  async function currentUser(): Promise<SessionUser | null> {
    if (!deps.hasSession()) return null
    try {
      const response = await deps.fetchAsUser('/api/auth/me', { headers: { accept: 'application/json' } })
      if (!response.ok) {
        await response.body?.cancel()
        return null
      }
      const body = (await response.json()) as { user?: unknown }
      return body.user && typeof body.user === 'object' ? toSessionUser(body.user) : null
    } catch {
      return null
    }
  }

  const skippedFor = () => deps.readSkipCookie() || null

  return {
    currentUser,
    skippedFor,

    async state(): Promise<ProfileState> {
      return { user: await currentUser(), language: languageFromAcceptLanguage(deps.acceptLanguage()), skippedFor: skippedFor() }
    },

    /**
     * Saves one step: its fields, validated by the step's schema, or for the
     * review `complete: true`. Field errors come back as Strapi's
     * ValidationError (`details.errors[].path`), Strapi's own (a taken
     * username) unchanged.
     */
    async saveStep(input: unknown): Promise<AuthResult<{ user: SessionUser; step: ProfileStepId }>> {
      const parsed = profileStepInputSchema.safeParse(input)
      if (!parsed.success) return { data: null, error: validationError(parsed.error.issues) }
      const { step, values } = parsed.data
      let update: ProfileUpdate
      if (step === 'review') {
        update = { complete: true }
      } else {
        const fields = STEP_SCHEMAS[step].safeParse(values ?? {})
        if (!fields.success) return { data: null, error: validationError(fields.error.issues) }
        update = fields.data
      }
      if (!deps.hasSession()) {
        return fail({ error: { status: 401, name: 'UnauthorizedError', message: 'Sign in first', details: {} } }, 401)
      }
      let response: Response
      try {
        response = await deps.fetchAsUser('/api/auth/profile', {
          method: 'PUT',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(update),
        })
      } catch (error) {
        return fail(error, 502)
      }
      const body = (await response.json().catch(() => ({}))) as { user?: unknown }
      if (!response.ok) return fail(body, response.status)
      if (!body.user) return fail(new Error('Strapi did not return the user'), 502)
      return ok({ user: toSessionUser(body.user), step })
    },

    /** "Skip for now": the skip cookie names the signed-in user; then on to `nextUrl` (a local path). */
    async skip(input: unknown): Promise<AuthResult<{ skippedFor: string; href: string }>> {
      const parsed = nextUrlInputSchema.safeParse(input ?? {})
      const href = (parsed.success ? nextUrlSchema.parse(parsed.data.nextUrl) : undefined) ?? DEFAULT_SIGNED_IN_PATH
      const user = await currentUser()
      if (!user) return fail({ error: { status: 401, name: 'UnauthorizedError', message: 'Sign in first', details: {} } }, 401)
      const id = String(user.id)
      deps.writeSkipCookie(id)
      return ok({ skippedFor: id, href })
    },

    /**
     * Where a sign-in that just happened goes: `nextUrl` (a local path, the
     * account page by default), or the complete-profile page first, with
     * `nextUrl` kept, while the profile is incomplete and not skipped in this
     * browser session. Read from the session the sign-in has just set.
     */
    async afterSignInTarget(input: unknown): Promise<AfterSignInTarget> {
      const parsed = nextUrlInputSchema.safeParse(input ?? {})
      const href = (parsed.success ? nextUrlSchema.parse(parsed.data.nextUrl) : undefined) ?? DEFAULT_SIGNED_IN_PATH
      const user = await currentUser()
      return profileRedirect(user, href, skippedFor(), deps.authEnabled) ?? { href }
    },
  }
}

export type ProfileActions = ReturnType<typeof createProfileActions>
