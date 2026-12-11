// @vitest-environment jsdom
import type { SessionUser } from '@cms/strapi-client/auth'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { exportFileName } from '@/lib/auth/account-data'

import { YourDataSection } from './your-data-section'

configure({ asyncUtilTimeout: 5000 })

// The typed client, pointed at a fake Strapi (no session middleware in a unit test).
vi.mock('@/lib/api', async () => {
  const { createStrapiApi } = await import('@cms/strapi-client')
  return createStrapiApi({ baseUrl: 'http://strapi.test/api', fetch: (request: Request) => globalThis.fetch(request) })
})

// Every sign-in method on, whatever the test environment's switches.
vi.mock('@cms/shared', async (importOriginal) => {
  const shared = await importOriginal<typeof import('@cms/shared')>()
  return { ...shared, AUTH_FEATURES: { ...shared.AUTH_FEATURES, enabled: true, password: true, magicLink: true, phoneOtp: false, oauth: [] } }
})

const deleteAccountFn = vi.fn()
vi.mock('@/lib/auth/server-fns', () => {
  const unused = () => vi.fn()
  return {
    deleteAccountFn: () => deleteAccountFn(),
    changePasswordFn: unused(),
    magicLinkVerifyFn: unused(),
    phoneVerifyFn: unused(),
    resetPasswordFn: unused(),
    signInEmailFn: unused(),
    signOutFn: unused(),
    signUpEmailFn: unused(),
    socialCallbackFn: unused(),
    afterSignInTargetFn: unused(),
  }
})

const navigate = vi.fn(async () => undefined)
const reloadSession = vi.fn(async () => undefined)
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useRouter: () => ({ navigate }),
}))
vi.mock('@/lib/auth/use-after-sign-in', () => ({ useReloadSession: () => reloadSession }))

const user: SessionUser = {
  id: 7,
  documentId: 'u7',
  username: 'ada',
  email: 'ada@example.com',
  provider: 'local',
  confirmed: true,
  blocked: false,
  createdAt: '',
  updatedAt: '',
  role: { type: 'member', name: 'Member' },
  firstName: 'Ada',
  lastName: null,
  language: 'en',
  profileCompletedAt: null,
}

interface Call {
  method: string
  path: string
  body: unknown
}
let calls: Call[] = []
let reauth = { method: 'password', recentSignIn: false, maxAgeSeconds: 600 }
const exported = {
  format: 'cms-personal-data/1',
  exportedAt: '2026-12-11T10:00:00.000Z',
  subject: { emails: ['ada@example.com'], phones: [] },
  data: { account: { user: { email: 'ada@example.com' } }, contactMessages: [] },
}

const strapiError = (status: number, code: string, message = 'Nope') =>
  Response.json({ data: null, error: { status, name: status === 400 ? 'ValidationError' : 'ApplicationError', message, details: { code } } }, { status })

function fakeStrapi() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init)
    const path = new URL(request.url).pathname.replace(/^\/api/, '')
    const text = request.method === 'GET' ? '' : await request.text()
    const body = text ? JSON.parse(text) : undefined
    calls.push({ method: request.method, path, body })
    if (path === '/auth/me/export') return Response.json(exported)
    if (path === '/auth/me/reauth' && request.method === 'GET') return Response.json(reauth)
    if (path === '/auth/me/reauth' && request.method === 'POST') {
      if (body.password !== 'right-password') return strapiError(400, 'INVALID_PASSWORD')
      reauth = { ...reauth, recentSignIn: true }
      return Response.json(reauth)
    }
    if (path === '/auth/identities') {
      return Response.json({ data: [{ documentId: 'i1', provider: 'magic_link', email: 'ada@example.com', phone: null, verifiedAt: null, createdAt: '' }] })
    }
    if (path === '/auth/magic-link/send') return new Response(null, { status: 204 })
    return Response.json({ data: null, error: { status: 404, name: 'NotFoundError', message: 'Not Found', details: {} } }, { status: 404 })
  })
}

function renderSection(props: { confirmDelete?: boolean } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <YourDataSection user={user} {...props} />
    </QueryClientProvider>,
  )
}

const dialog = () => screen.findByTestId('delete-account-dialog')

beforeEach(() => {
  calls = []
  reauth = { method: 'password', recentSignIn: false, maxAgeSeconds: 600 }
  vi.stubGlobal('fetch', fakeStrapi())
  deleteAccountFn.mockResolvedValue({ data: { deleted: true }, error: null })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Your data: download', () => {
  it('saves the export as a dated JSON file', async () => {
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:export')
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    renderSection()

    fireEvent.click(screen.getByRole('button', { name: 'Download my data' }))
    await waitFor(() => expect(click).toHaveBeenCalledOnce())
    expect(calls).toContainEqual({ method: 'GET', path: '/auth/me/export', body: undefined })
    const anchor = click.mock.contexts[0] as HTMLAnchorElement
    expect(anchor.download).toBe(exportFileName())
    const blob = createObjectURL.mock.calls[0]![0]
    expect(JSON.parse(await blob.text())).toEqual(exported)
    click.mockRestore()
  })

  it('names the file after the day', () => {
    expect(exportFileName(new Date('2026-03-04T23:00:00.000Z'))).toBe('my-data-2026-03-04.json')
  })
})

describe('Your data: delete my account', () => {
  it('asks for the password, then the irreversible confirmation, then deletes and leaves', async () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
    const box = within(await dialog())
    expect(box.getByText(/cannot be recovered/)).toBeTruthy()

    fireEvent.change(await box.findByLabelText(/Password/), { target: { value: 'wrong-password' } })
    fireEvent.click(box.getByRole('button', { name: 'Continue' }))
    expect(await box.findByText('This password is not correct.')).toBeTruthy()

    fireEvent.change(box.getByLabelText(/Password/), { target: { value: 'right-password' } })
    fireEvent.click(box.getByRole('button', { name: 'Continue' }))

    const remove = await box.findByRole('button', { name: 'Delete my account' })
    expect((remove as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(box.getByRole('checkbox'))
    expect((remove as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(remove)

    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/auth/account-deleted', replace: true }))
    expect(deleteAccountFn).toHaveBeenCalledOnce()
    expect(reloadSession).toHaveBeenCalledOnce()
    expect(calls.filter((call) => call.method === 'POST' && call.path === '/auth/me/reauth').map((call) => call.body)).toEqual([
      { password: 'wrong-password' },
      { password: 'right-password' },
    ])
  })

  it('a passwordless account signs in again with an email link that comes back here', async () => {
    reauth = { method: 'recentSignIn', recentSignIn: false, maxAgeSeconds: 600 }
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
    const box = within(await dialog())

    fireEvent.click(await box.findByRole('button', { name: 'Email me a sign-in link' }))
    expect(await box.findByText(/We emailed a sign-in link/)).toBeTruthy()
    expect(calls.find((call) => call.path === '/auth/magic-link/send')?.body).toEqual({
      email: 'ada@example.com',
      callbackURL: '/account?confirm=delete',
    })
    expect(box.queryByRole('checkbox')).toBeNull()
    expect(deleteAccountFn).not.toHaveBeenCalled()
  })

  it('opens on its own when the sign-in comes back (?confirm=delete), already confirmed', async () => {
    reauth = { method: 'recentSignIn', recentSignIn: true, maxAgeSeconds: 600 }
    renderSection({ confirmDelete: true })
    const box = within(await dialog())
    expect(await box.findByRole('checkbox')).toBeTruthy()
  })

  it('goes back to the re-authentication when Strapi says the confirmation expired', async () => {
    reauth = { method: 'password', recentSignIn: true, maxAgeSeconds: 600 }
    deleteAccountFn.mockImplementation(async () => {
      reauth = { ...reauth, recentSignIn: false }
      return { data: null, error: { data: null, error: { status: 403, name: 'PolicyError', message: 'Confirm', details: { code: 'REAUTH_REQUIRED' } } } }
    })
    renderSection({ confirmDelete: true })
    const box = within(await dialog())
    fireEvent.click(await box.findByRole('checkbox'))
    fireEvent.click(box.getByRole('button', { name: 'Delete my account' }))
    expect(await box.findByLabelText(/Password/)).toBeTruthy()
    expect(navigate).not.toHaveBeenCalled()
  })
})
