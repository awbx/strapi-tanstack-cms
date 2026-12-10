import { describe, expect, it, vi } from 'vitest'

import { serializeCookie } from '@/lib/session/cookies'

import { PROFILE_SKIP_COOKIE } from './profile'
import { createProfileActions, skipCookieOptions, type ProfileActionDeps } from './profile.server'
import { toWire } from './server-fns'

const STRAPI = 'http://strapi.internal:1337'
const base = {
  id: 7,
  documentId: 'u7',
  username: 'user1234',
  email: 'ada@example.com',
  role: { id: 1, type: 'authenticated', name: 'Authenticated' },
  firstName: null,
  lastName: null,
  language: null,
  profileCompletedAt: null,
}

type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>

/** Strapi: `/api/auth/me` and `PUT /api/auth/profile` on one stored user. */
function strapi(initial: Record<string, unknown> = base): Handler & { user: Record<string, unknown> } {
  const state = { user: { ...initial } }
  const handler = (async (url: URL, init: RequestInit) => {
    if (url.pathname === '/api/auth/me') return Response.json({ user: state.user })
    if (url.pathname === '/api/auth/profile' && init.method === 'PUT') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      if (body.username === 'taken') {
        const message = 'This username is taken. Try another one.'
        return Response.json(
          { data: null, error: { status: 400, name: 'ValidationError', message, details: { errors: [{ path: ['username'], message, name: 'ValidationError' }] } } },
          { status: 400 },
        )
      }
      const { complete, ...fields } = body
      state.user = { ...state.user, ...fields, ...(complete ? { profileCompletedAt: '2026-12-10T00:00:00.000Z' } : {}) }
      return Response.json({ user: state.user })
    }
    return new Response('not found', { status: 404 })
  }) as Handler & { user: Record<string, unknown> }
  Object.defineProperty(handler, 'user', { get: () => state.user })
  return handler
}

function setup(handler: Handler = strapi(), overrides: Partial<ProfileActionDeps> = {}) {
  let skipCookie: string | undefined
  const fetchAsUser = vi.fn(async (path: string, init: RequestInit = {}) => handler(new URL(`${STRAPI}${path}`), init))
  const deps = {
    fetchAsUser,
    hasSession: vi.fn(() => true),
    readSkipCookie: vi.fn(() => skipCookie),
    writeSkipCookie: vi.fn((value: string) => {
      skipCookie = value
    }),
    acceptLanguage: vi.fn((): string | undefined => 'uk-UA,uk;q=0.9,en;q=0.5'),
    authEnabled: true,
    ...overrides,
  } satisfies ProfileActionDeps
  return { actions: createProfileActions(deps), deps, fetchAsUser }
}

const calls = (fetchAsUser: ReturnType<typeof setup>['fetchAsUser'], path: string) =>
  fetchAsUser.mock.calls.filter(([called]) => called === path)

describe('complete-profile server actions', () => {
  it('state: the user fresh from Strapi, the Accept-Language locale, the skip cookie', async () => {
    const { actions, fetchAsUser } = setup()
    const state = await actions.state()
    expect(state.user).toMatchObject({ id: 7, username: 'user1234', role: { type: 'authenticated', name: 'Authenticated' } })
    expect(state.language).toBe('uk')
    expect(state.skippedFor).toBeNull()
    expect(calls(fetchAsUser, '/api/auth/me')).toHaveLength(1)
  })

  it('state: no session, no user (and no call to Strapi)', async () => {
    const { actions, fetchAsUser } = setup(strapi(), { hasSession: () => false })
    expect((await actions.state()).user).toBeNull()
    expect(fetchAsUser).not.toHaveBeenCalled()
  })

  it('saveStep: validates with the step schema, PUTs it as the user, returns the saved user', async () => {
    const strapiMock = strapi()
    const { actions, fetchAsUser } = setup(strapiMock)
    const result = await actions.saveStep({ step: 'about', values: { firstName: 'Ada', lastName: 'Lovelace', username: 'ada.lovelace' } })
    expect(result.error).toBeNull()
    expect(result.data).toMatchObject({ step: 'about', user: { firstName: 'Ada', username: 'ada.lovelace' } })
    const [[, init]] = calls(fetchAsUser, '/api/auth/profile') as [[string, RequestInit]]
    expect(init.method).toBe('PUT')
    expect(JSON.parse(String(init.body))).toEqual({ firstName: 'Ada', lastName: 'Lovelace', username: 'ada.lovelace' })
    expect(strapiMock.user).toMatchObject({ firstName: 'Ada' })
  })

  it('saveStep: only the step’s own fields reach Strapi', async () => {
    const { actions, fetchAsUser } = setup()
    await actions.saveStep({ step: 'work', values: { jobTitle: 'Analyst', company: 'Acme', teamSize: '', role: 'admin', profileCompletedAt: 'x' } })
    const [[, init]] = calls(fetchAsUser, '/api/auth/profile') as [[string, RequestInit]]
    expect(JSON.parse(String(init.body))).toEqual({ jobTitle: 'Analyst', company: 'Acme', teamSize: '' })
  })

  it('saveStep: invalid fields come back as field errors, Strapi not called', async () => {
    const { actions, fetchAsUser } = setup()
    const result = await actions.saveStep({ step: 'about', values: { firstName: ' ', lastName: 'Lovelace', username: 'ab' } })
    expect(result.error?.error.name).toBe('ValidationError')
    expect(result.error?.error.details.errors?.map((e) => e.path)).toEqual([['firstName'], ['username']])
    expect(calls(fetchAsUser, '/api/auth/profile')).toHaveLength(0)

    const unknownStep = await actions.saveStep({ step: 'admin', values: {} })
    expect(unknownStep.error?.error.name).toBe('ValidationError')
  })

  it("saveStep: Strapi's field error (a taken username) comes back in the shape the forms map", async () => {
    const { actions } = setup()
    const result = toWire(await actions.saveStep({ step: 'about', values: { firstName: 'Ada', lastName: 'Lovelace', username: 'taken' } }))
    expect(result).toEqual({
      data: null,
      error: {
        data: null,
        error: {
          status: 400,
          name: 'ValidationError',
          message: 'This username is taken. Try another one.',
          details: { errors: [{ path: ['username'], message: 'This username is taken. Try another one.', name: 'ValidationError' }] },
        },
      },
    })
  })

  it('saveStep: the review asks Strapi to mark the profile complete', async () => {
    const { actions, fetchAsUser } = setup(strapi({ ...base, firstName: 'Ada', lastName: 'Lovelace', language: 'en' }))
    const result = await actions.saveStep({ step: 'review', values: { anything: true } })
    const [[, init]] = calls(fetchAsUser, '/api/auth/profile') as [[string, RequestInit]]
    expect(JSON.parse(String(init.body))).toEqual({ complete: true })
    expect(result.data?.user.profileCompletedAt).toBe('2026-12-10T00:00:00.000Z')
  })

  it('saveStep: signed out is a 401', async () => {
    const { actions, fetchAsUser } = setup(strapi(), { hasSession: () => false })
    const result = await actions.saveStep({ step: 'work', values: { jobTitle: '', company: '', teamSize: '' } })
    expect(result.error?.error.status).toBe(401)
    expect(fetchAsUser).not.toHaveBeenCalled()
  })

  it('skip: the cookie names the signed-in user (from Strapi, not the browser), on to nextUrl', async () => {
    const { actions, deps } = setup()
    const result = await actions.skip({ nextUrl: '/articles?page=2' })
    expect(result.data).toEqual({ skippedFor: '7', href: '/articles?page=2' })
    expect(deps.writeSkipCookie).toHaveBeenCalledWith('7')
    expect(actions.skippedFor()).toBe('7')
  })

  it('skip: a nextUrl that leaves the site goes to the account page; signed out sets nothing', async () => {
    const { actions } = setup()
    expect((await actions.skip({ nextUrl: '//evil.example/x' })).data?.href).toBe('/account')
    expect((await actions.skip({ nextUrl: 'https://evil.example' })).data?.href).toBe('/account')

    const signedOut = setup(strapi(), { hasSession: () => false })
    expect((await signedOut.actions.skip({ nextUrl: '/articles' })).error?.error.status).toBe(401)
    expect(signedOut.deps.writeSkipCookie).not.toHaveBeenCalled()
  })

  it('afterSignInTarget: an incomplete profile goes to complete it first, nextUrl kept', async () => {
    const { actions } = setup()
    expect(await actions.afterSignInTarget({ nextUrl: '/articles' })).toEqual({ to: '/account/complete-profile', search: { nextUrl: '/articles' } })
    expect(await actions.afterSignInTarget({})).toEqual({ to: '/account/complete-profile', search: { nextUrl: '/account' } })
  })

  it('afterSignInTarget: complete, or skipped by this user, goes straight to nextUrl', async () => {
    const complete = setup(strapi({ ...base, profileCompletedAt: '2026-12-01T00:00:00.000Z' }))
    expect(await complete.actions.afterSignInTarget({ nextUrl: '/articles' })).toEqual({ href: '/articles' })

    const skipped = setup(strapi(), { readSkipCookie: () => '7' })
    expect(await skipped.actions.afterSignInTarget({ nextUrl: '/events' })).toEqual({ href: '/events' })

    // Skipped by another account on this browser: still asked.
    const other = setup(strapi(), { readSkipCookie: () => '8' })
    expect(await other.actions.afterSignInTarget({ nextUrl: '/events' })).toEqual({
      to: '/account/complete-profile',
      search: { nextUrl: '/events' },
    })
  })

  it('the skip cookie: httpOnly, SameSite=Lax, Secure on https, a session cookie', () => {
    expect(serializeCookie(PROFILE_SKIP_COOKIE, '7', skipCookieOptions('https://site.example/_serverFn/x'))).toBe(
      'cms_profile_skip=7; Path=/; HttpOnly; Secure; SameSite=Lax',
    )
    expect(serializeCookie(PROFILE_SKIP_COOKIE, '7', skipCookieOptions('http://localhost:3000/_serverFn/x'))).toBe(
      'cms_profile_skip=7; Path=/; HttpOnly; SameSite=Lax',
    )
  })

  it('afterSignInTarget: never off the site', async () => {
    const { actions } = setup(strapi({ ...base, profileCompletedAt: '2026-12-01T00:00:00.000Z' }))
    expect(await actions.afterSignInTarget({ nextUrl: '//evil.example' })).toEqual({ href: '/account' })
  })
})
