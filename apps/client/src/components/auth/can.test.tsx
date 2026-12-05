// @vitest-environment jsdom
import { SESSION_QUERY_KEY, type Session } from '@cms/strapi-client/auth'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'

import { authClient } from '@/lib/auth/client'

import { Can } from './can'

// The app's fetch client, minus the Start runtime (its base URL and session middleware are isomorphic): the browser's view.
const network = vi.hoisted(() => ({
  handler: (_request: Request): Response | Promise<Response> => new Response(null, { status: 404 }),
  requests: [] as Request[],
}))
vi.mock('@/lib/api', async () => {
  const { createStrapiApi } = await import('@cms/strapi-client')
  return createStrapiApi({
    baseUrl: 'http://site.test/api/strapi',
    fetch: (async (request: Request) => {
      network.requests.push(request.clone())
      return network.handler(request)
    }) as typeof fetch,
  })
})

// Access control on for these tests (it is off in the committed FEATURES).
vi.mock('@cms/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cms/shared')>()
  return { ...actual, AUTH_FEATURES: { ...actual.AUTH_FEATURES, enabled: true, accessControl: true } }
})

// What GET /auth/me carries: the role's type and name only.
const role = (type: string) => ({ type, name: type })
const session = (type: string | null): Session => ({
  user: {
    id: 1,
    documentId: 'u1',
    username: 'ada',
    email: 'ada@example.com',
    provider: 'local',
    confirmed: true,
    blocked: false,
    phoneNumber: '+212612345678',
    createdAt: '',
    updatedAt: '',
    role: type ? role(type) : null,
  },
})

function withSession(value: Session | null, children: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
  queryClient.setQueryData(SESSION_QUERY_KEY, value)
  return render(<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>)
}

afterEach(cleanup)

describe('<Can>', () => {
  const approve = (
    <Can resource="leadSubmission" action="approve" fallback={<span>no</span>}>
      <span>approve</span>
    </Can>
  )

  it('renders for a role with the grant', () => {
    withSession(session('reviewer'), approve)
    expect(screen.getByText('approve')).toBeTruthy()
  })

  it('renders the fallback for a role without it', () => {
    withSession(session('member'), approve)
    expect(screen.getByText('no')).toBeTruthy()
  })

  it('renders the fallback when signed out or without a role', () => {
    withSession(null, approve)
    expect(screen.getByText('no')).toBeTruthy()
    cleanup()
    withSession(session(null), approve)
    expect(screen.getByText('no')).toBeTruthy()
  })

  it("loads the session's role from GET /auth/me", async () => {
    network.handler = (request) =>
      new URL(request.url).pathname.endsWith('/auth/me')
        ? Response.json(session('reviewer'))
        : Response.json({ data: null, error: { status: 404, name: 'NotFoundError', message: 'Not Found', details: {} } }, { status: 404 })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={queryClient}>{approve}</QueryClientProvider>)
    expect(await screen.findByText('approve')).toBeTruthy()
    expect(network.requests.map((r) => `${r.method} ${new URL(r.url).pathname}`)).toEqual(['GET /api/strapi/auth/me'])
  })

  it('understands scoped grants', () => {
    withSession(
      session('member'),
      <Can resource="leadSubmission" action="read">
        <span>read</span>
      </Can>,
    )
    expect(screen.getByText('read')).toBeTruthy()
  })
})

describe('auth client types', () => {
  it('checks actions and types the session user', () => {
    // @ts-expect-error not an action of leadSubmission
    authClient.can('leadSubmission', 'approvee')
    // @ts-expect-error not an action of leadSubmission
    ;<Can resource="leadSubmission" action="approvee">x</Can>
    type Data = ReturnType<typeof authClient.useSession>['data']
    expectTypeOf<NonNullable<Data>['user']['phoneNumber']>().toEqualTypeOf<string | null | undefined>()
    expectTypeOf<NonNullable<Data>['user']['role']>().toEqualTypeOf<{ type: string; name: string } | null>()
  })
})
