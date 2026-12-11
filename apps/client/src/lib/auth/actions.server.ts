import '@tanstack/react-start/server-only'

import {
  fail,
  ok,
  validationError,
  type AuthResult,
  type ServerSignedIn,
  type ServerSignedUp,
  type ServerSocialSignedIn,
} from '@cms/strapi-client/auth'
import {
  changePasswordSchema,
  magicLinkVerifySchema,
  oauthCallbackSchema,
  phoneVerifySchema,
  resetPasswordSchema,
  signInEmailSchema,
  signUpEmailSchema,
  type AuthUser,
} from '@cms/strapi-schemas/auth'

import type { SessionTokens } from '@/lib/session/cookies'

/*
 * The calls that issue (or end) a Strapi session, run on the Start server:
 * the tokens go into the httpOnly cookies and only the user goes back to the
 * browser. Framework-free (the server functions in ./server-fns.ts wire the
 * request's cookies in), so tests drive it with a mock fetch.
 *
 * Every input is parsed again here with the same zod schema as the client:
 * a server function is a public endpoint.
 */

export interface AuthActionDeps {
  /** Strapi's origin on the internal network (STRAPI_INTERNAL_URL), without /api. */
  strapiUrl: string
  fetch?: typeof fetch
  /** fetch() as the signed-in user (Bearer from the cookies, refreshed); `path` below the origin. */
  fetchAsUser(path: string, init: RequestInit): Promise<Response>
  hasSession(): boolean
  establishSession(tokens: SessionTokens): void
  clearSession(): void
  /** Headers of the browser's request worth passing on (user-agent for the session's device name). */
  forwardedHeaders(): Record<string, string>
  /**
   * Strapi's grant session (`koa.sess`, `koa.sess.sig`) as a Cookie header for
   * Strapi, from the site cookies the OAuth relay keeps it in, if any.
   */
  oauthSessionCookie(): string | undefined
  /** Drops the relay's grant session cookies (single use). */
  clearOAuthSession(): void
  /** Where `signIn.social` asked to go afterwards (read once, then cleared). */
  takeOAuthCallbackURL(): string | undefined
}

type Parsed<T> = { success: true; data: T } | { success: false; error: { issues: readonly { path: PropertyKey[]; message: string }[] } }

function parse<T>(schema: { safeParse(input: unknown): Parsed<T> }, input: unknown): { data: T } | { error: AuthResult<never> } {
  const parsed = schema.safeParse(input)
  if (!parsed.success) return { error: { data: null, error: validationError(parsed.error.issues) } }
  return { data: parsed.data }
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

interface TokenBody {
  jwt?: unknown
  refreshToken?: unknown
  user?: unknown
}

export function createAuthActions(deps: AuthActionDeps) {
  const base = deps.strapiUrl.replace(/\/+$/, '')
  const fetcher = deps.fetch ?? globalThis.fetch

  const anonymous = (path: string, init: RequestInit) => {
    const headers = new Headers(init.headers)
    for (const [name, value] of Object.entries(deps.forwardedHeaders())) headers.set(name, value)
    headers.set('accept', 'application/json')
    return fetcher(`${base}${path}`, { ...init, headers })
  }

  const postJson = (path: string, body: unknown) =>
    anonymous(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

  /** A Strapi sign-in answer: cookies written, tokens dropped from what goes back. */
  async function session(response: Response | Promise<Response>): Promise<AuthResult<ServerSignedIn>> {
    let res: Response
    try {
      res = await response
    } catch (error) {
      return fail(error, 502)
    }
    const body = (await readJson(res)) as TokenBody
    if (!res.ok) return fail(body, res.status)
    if (typeof body.jwt !== 'string' || typeof body.refreshToken !== 'string' || !body.user) {
      // jwtManagement must be 'refresh' (config/plugins.ts); anything else is a server misconfiguration.
      return fail(new Error('Strapi did not return a session'), 502)
    }
    deps.establishSession({ jwt: body.jwt, refreshToken: body.refreshToken })
    return ok({ user: body.user as AuthUser })
  }

  return {
    /** POST /api/auth/local */
    async signInEmail(input: unknown): Promise<AuthResult<ServerSignedIn>> {
      const parsed = parse(signInEmailSchema, input)
      if ('error' in parsed) return parsed.error
      const { email, password } = parsed.data
      return session(postJson('/api/auth/local', { identifier: email, password }))
    },

    /** POST /api/auth/local/register: a session, or none until the email is confirmed. */
    async signUpEmail(input: unknown): Promise<AuthResult<ServerSignedUp>> {
      const parsed = parse(signUpEmailSchema, input)
      if ('error' in parsed) return parsed.error
      let res: Response
      try {
        res = await postJson('/api/auth/local/register', parsed.data)
      } catch (error) {
        return fail(error, 502)
      }
      const body = (await readJson(res)) as TokenBody
      if (!res.ok) return fail(body, res.status)
      if (typeof body.jwt === 'string' && typeof body.refreshToken === 'string') {
        deps.establishSession({ jwt: body.jwt, refreshToken: body.refreshToken })
        return ok({ user: body.user as AuthUser, session: true })
      }
      return ok({ user: body.user as AuthUser, session: false })
    },

    /** POST /api/auth/reset-password: new password from the email's code, then a new session. */
    async resetPassword(input: unknown): Promise<AuthResult<ServerSignedIn>> {
      const parsed = parse(resetPasswordSchema, input)
      if ('error' in parsed) return parsed.error
      return session(postJson('/api/auth/reset-password', parsed.data))
    },

    /** POST /api/auth/change-password (signed in): Strapi ends the other sessions and issues a new one. */
    async changePassword(input: unknown): Promise<AuthResult<ServerSignedIn>> {
      const parsed = parse(changePasswordSchema, input)
      if ('error' in parsed) return parsed.error
      if (!deps.hasSession()) return fail({ error: { status: 401, name: 'UnauthorizedError', message: 'Sign in first', details: {} } }, 401)
      return session(
        deps.fetchAsUser('/api/auth/change-password', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json', ...deps.forwardedHeaders() },
          body: JSON.stringify(parsed.data),
        }),
      )
    },

    /** POST /api/auth/magic-link/verify */
    async magicLinkVerify(input: unknown): Promise<AuthResult<ServerSignedIn>> {
      const parsed = parse(magicLinkVerifySchema, input)
      if ('error' in parsed) return parsed.error
      return session(postJson('/api/auth/magic-link/verify', parsed.data))
    },

    /** POST /api/auth/phone/verify */
    async phoneVerify(input: unknown): Promise<AuthResult<ServerSignedIn>> {
      const parsed = parse(phoneVerifySchema, input)
      if ('error' in parsed) return parsed.error
      return session(postJson('/api/auth/phone/verify', parsed.data))
    },

    /**
     * GET /api/auth/:provider/callback with Strapi's grant session (the
     * provider's answer, kept there by `/api/connect/:provider/callback`
     * through the OAuth relay). Signed in, it links the provider to the
     * account instead. The grant session is dropped either way.
     */
    async socialCallback(input: unknown): Promise<AuthResult<ServerSocialSignedIn>> {
      const parsed = parse(oauthCallbackSchema, input)
      if ('error' in parsed) return parsed.error
      const callbackURL = deps.takeOAuthCallbackURL()
      const grant = deps.oauthSessionCookie()
      deps.clearOAuthSession()
      if (!grant) {
        return fail(
          { error: { status: 400, name: 'ApplicationError', message: 'The sign-in with this provider expired, start again', details: {} } },
          400,
        )
      }
      const path = `/api/auth/${encodeURIComponent(parsed.data.provider)}/callback`
      const init = { method: 'GET', headers: { accept: 'application/json', cookie: grant, ...deps.forwardedHeaders() } }
      const result = await session(deps.hasSession() ? deps.fetchAsUser(path, init) : anonymous(path, init))
      return result.data ? ok({ ...result.data, ...(callbackURL ? { callbackURL } : {}) }) : result
    },

    /**
     * DELETE /api/auth/me: erases the account (Strapi checks the session was
     * confirmed recently, REAUTH_REQUIRED otherwise), then clears the cookies.
     * Strapi has already ended every session; nothing to sign out of.
     */
    async deleteAccount(): Promise<AuthResult<{ deleted: true }>> {
      if (!deps.hasSession()) return fail({ error: { status: 401, name: 'UnauthorizedError', message: 'Sign in first', details: {} } }, 401)
      let res: Response
      try {
        res = await deps.fetchAsUser('/api/auth/me', { method: 'DELETE', headers: { accept: 'application/json', ...deps.forwardedHeaders() } })
      } catch (error) {
        return fail(error, 502)
      }
      if (!res.ok) return fail(await readJson(res), res.status)
      await res.body?.cancel()
      deps.clearSession()
      return ok({ deleted: true as const })
    },

    /** POST /api/auth/logout (revokes this device's refresh token), then clears the cookies anyway. */
    async signOut(): Promise<AuthResult<{ ok: true }>> {
      if (deps.hasSession()) {
        try {
          const response = await deps.fetchAsUser('/api/auth/logout', {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: '{}',
          })
          await response.body?.cancel()
        } catch {
          // Strapi unreachable: the refresh token expires on its own.
        }
      }
      deps.clearSession()
      return ok({ ok: true as const })
    },
  }
}

export type AuthActions = ReturnType<typeof createAuthActions>
