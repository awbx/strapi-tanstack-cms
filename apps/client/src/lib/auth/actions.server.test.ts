import { describe, expect, it, vi } from 'vitest'

import { createAuthActions, type AuthActionDeps } from './actions.server'
import { toWire } from './server-fns'

const STRAPI = 'http://strapi.internal:1337'
const user = { id: 1, documentId: 'u1', username: 'ada', email: 'ada@example.com', provider: 'local', confirmed: true, blocked: false }
const tokens = { jwt: 'access.jwt', refreshToken: 'refresh-token' }

type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>

function setup(handler: Handler = () => Response.json({ ...tokens, user }), overrides: Partial<AuthActionDeps> = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => handler(new URL(String(input)), init))
  const deps = {
    strapiUrl: STRAPI,
    fetch: fetchMock as typeof fetch,
    fetchAsUser: vi.fn(async (path: string, init: RequestInit) => handler(new URL(`${STRAPI}${path}`), init)),
    hasSession: vi.fn(() => false),
    establishSession: vi.fn(),
    clearSession: vi.fn(),
    forwardedHeaders: () => ({ 'user-agent': 'Firefox' }),
    oauthSessionCookie: vi.fn((): string | undefined => 'koa.sess=abc; koa.sess.sig=def'),
    clearOAuthSession: vi.fn(),
    takeOAuthCallbackURL: vi.fn((): string | undefined => '/articles'),
    ...overrides,
  } satisfies AuthActionDeps
  return { actions: createAuthActions(deps), deps, fetchMock }
}

const body = (init: RequestInit) => JSON.parse(String(init.body))
const strapiError = (status: number, message: string, details: Record<string, unknown> = {}) =>
  Response.json({ data: null, error: { status, name: status === 400 ? 'ValidationError' : 'ApplicationError', message, details } }, { status })

describe('auth server actions', () => {
  it('signInEmail: POST /api/auth/local, tokens into the session, only the user back', async () => {
    const { actions, deps, fetchMock } = setup()
    const result = await actions.signInEmail({ email: 'ada@example.com', password: 'secret' })

    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toBe(`${STRAPI}/api/auth/local`)
    expect(body(init!)).toEqual({ identifier: 'ada@example.com', password: 'secret' })
    expect(new Headers(init!.headers).get('user-agent')).toBe('Firefox')
    expect(deps.establishSession).toHaveBeenCalledWith(tokens)
    expect(result).toEqual({ data: { user }, error: null })
    expect(JSON.stringify(result)).not.toContain('refresh-token')
  })

  it('rejects invalid input without calling Strapi', async () => {
    const { actions, deps, fetchMock } = setup()
    for (const result of [
      await actions.signInEmail({ email: 'nope', password: 'x' }),
      await actions.signInEmail(undefined),
      await actions.signUpEmail({ username: 'ada', email: 'ada@example.com', password: 'short' }),
      await actions.magicLinkVerify({ token: 'short' }),
      await actions.phoneVerify({ phoneNumber: '0612345678', code: '123456' }),
      await actions.resetPassword({ code: 'c', password: 'long enough', passwordConfirmation: 'different' }),
      await actions.changePassword({ currentPassword: 'x', password: 'short', passwordConfirmation: 'short' }),
      await actions.socialCallback({ provider: '../users/me' }),
    ]) {
      expect(result.error?.error.name).toBe('ValidationError')
    }
    expect(fetchMock).not.toHaveBeenCalled()
    expect(deps.establishSession).not.toHaveBeenCalled()
  })

  it('passes Strapi errors on, with the auth-extras code', async () => {
    const { actions, deps } = setup(() => strapiError(400, 'Invalid code', { code: 'INVALID_CODE' }))
    const result = await actions.phoneVerify({ phoneNumber: '+212612345678', code: '123456' })
    expect(result.error?.error).toMatchObject({ status: 400, message: 'Invalid code', details: { code: 'INVALID_CODE' } })
    expect(deps.establishSession).not.toHaveBeenCalled()
  })

  it('magicLinkVerify and phoneVerify post to their routes and start a session', async () => {
    const { actions, deps, fetchMock } = setup()
    await actions.magicLinkVerify({ token: 't'.repeat(32) })
    await actions.phoneVerify({ phoneNumber: '+212612345678', code: '123456' })
    expect(fetchMock.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      '/api/auth/magic-link/verify',
      '/api/auth/phone/verify',
    ])
    expect(deps.establishSession).toHaveBeenCalledTimes(2)
  })

  it('signUpEmail without a session while the email is unconfirmed', async () => {
    const { actions, deps } = setup(() => Response.json({ user }))
    const result = await actions.signUpEmail({ username: 'ada', email: 'ada@example.com', password: 'long enough' })
    expect(result.data).toEqual({ user, session: false })
    expect(deps.establishSession).not.toHaveBeenCalled()
  })

  it('a sign-in answer without tokens is an error, not a half session', async () => {
    const { actions, deps } = setup(() => Response.json({ jwt: 'only-access', user }))
    const result = await actions.signInEmail({ email: 'ada@example.com', password: 'x' })
    expect(result.error?.error.status).toBe(502)
    expect(deps.establishSession).not.toHaveBeenCalled()
  })

  it('Strapi down is a 502 error result', async () => {
    const { actions } = setup(() => {
      throw new TypeError('fetch failed')
    })
    expect((await actions.signInEmail({ email: 'ada@example.com', password: 'x' })).error?.error.status).toBe(502)
  })

  it('changePassword needs a session and goes as the user', async () => {
    const signedOut = setup()
    expect((await signedOut.actions.changePassword({ currentPassword: 'old pass', password: 'new password', passwordConfirmation: 'new password' })).error?.error.status).toBe(401)

    const { actions, deps } = setup(undefined, { hasSession: () => true })
    const result = await actions.changePassword({ currentPassword: 'old pass', password: 'new password', passwordConfirmation: 'new password' })
    expect(deps.fetchAsUser).toHaveBeenCalledWith('/api/auth/change-password', expect.objectContaining({ method: 'POST' }))
    expect(deps.establishSession).toHaveBeenCalledWith(tokens)
    expect(result.data?.user).toEqual(user)
  })

  it('socialCallback hands Strapi its grant session and returns the saved callbackURL', async () => {
    const { actions, deps, fetchMock } = setup()
    const result = await actions.socialCallback({ provider: 'google' })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toBe(`${STRAPI}/api/auth/google/callback`)
    expect(new Headers(init!.headers).get('cookie')).toBe('koa.sess=abc; koa.sess.sig=def')
    expect(deps.establishSession).toHaveBeenCalledWith(tokens)
    expect(deps.clearOAuthSession).toHaveBeenCalledOnce()
    expect(result.data).toEqual({ user, callbackURL: '/articles' })
  })

  it('socialCallback links as the signed-in user', async () => {
    const { actions, deps, fetchMock } = setup(undefined, { hasSession: () => true })
    await actions.socialCallback({ provider: 'google' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(deps.fetchAsUser).toHaveBeenCalledWith('/api/auth/google/callback', expect.anything())
  })

  it('socialCallback without the grant session asks to start again', async () => {
    const { actions, fetchMock } = setup(undefined, { oauthSessionCookie: () => undefined })
    const result = await actions.socialCallback({ provider: 'google' })
    expect(result.error?.error.status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('signOut revokes in Strapi and clears the cookies, even when Strapi fails', async () => {
    const { actions, deps } = setup(
      () => {
        throw new TypeError('down')
      },
      { hasSession: () => true },
    )
    expect(await actions.signOut()).toEqual({ data: { ok: true }, error: null })
    expect(deps.fetchAsUser).toHaveBeenCalledWith('/api/auth/logout', expect.objectContaining({ method: 'POST' }))
    expect(deps.clearSession).toHaveBeenCalled()
  })

  it('deleteAccount: DELETE /api/auth/me as the user, then the cookies are cleared', async () => {
    const { actions, deps } = setup(() => new Response(null, { status: 204 }), { hasSession: () => true })
    expect(await actions.deleteAccount()).toEqual({ data: { deleted: true }, error: null })
    expect(deps.fetchAsUser).toHaveBeenCalledWith('/api/auth/me', expect.objectContaining({ method: 'DELETE' }))
    expect(deps.clearSession).toHaveBeenCalledOnce()
  })

  it('deleteAccount keeps the session when Strapi wants a re-authentication first', async () => {
    const { actions, deps } = setup(
      () => Response.json({ data: null, error: { status: 403, name: 'PolicyError', message: 'Confirm', details: { code: 'REAUTH_REQUIRED' } } }, { status: 403 }),
      { hasSession: () => true },
    )
    const result = await actions.deleteAccount()
    expect(result.error?.error).toMatchObject({ status: 403, details: { code: 'REAUTH_REQUIRED' } })
    expect(deps.clearSession).not.toHaveBeenCalled()
  })

  it('deleteAccount needs a session', async () => {
    const { actions, deps } = setup()
    expect((await actions.deleteAccount()).error?.error.status).toBe(401)
    expect(deps.fetchAsUser).not.toHaveBeenCalled()
  })
})

describe('toWire', () => {
  it('keeps what the UI reads and drops the rest', () => {
    const wire = toWire({
      data: null,
      error: {
        data: null,
        error: {
          status: 400,
          name: 'ValidationError',
          message: 'Bad',
          details: { code: 'INVALID_CODE', errors: [{ path: ['code'], message: 'Wrong', name: 'ValidationError', value: new Date() }], extra: () => 1 },
        },
      },
    })
    expect(wire).toEqual({
      data: null,
      error: {
        data: null,
        error: {
          status: 400,
          name: 'ValidationError',
          message: 'Bad',
          details: { code: 'INVALID_CODE', errors: [{ path: ['code'], message: 'Wrong', name: 'ValidationError' }] },
        },
      },
    })
    expect(toWire({ data: { ok: true }, error: null })).toEqual({ data: { ok: true }, error: null })
  })
})
