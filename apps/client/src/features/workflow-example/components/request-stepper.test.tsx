// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NuqsAdapter } from 'nuqs/adapters/tanstack-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { requestQueries } from '../queries'
import { emptyFormValues, type RequestFormValues } from '../schemas'
import { RequestStepper } from './request-stepper'

// The router renders its first route asynchronously: slow on a busy machine (the whole suite in parallel).
configure({ asyncUtilTimeout: 5000 })

// The typed client, pointed at a fake Strapi (no session middleware in a unit test).
vi.mock('@/lib/api', async () => {
  const { createStrapiApi } = await import('@cms/strapi-client')
  return createStrapiApi({ baseUrl: 'http://strapi.test/api', fetch: (request: Request) => globalThis.fetch(request) })
})

const SITE = 'site00000000000000000001'
const ROOM = 'loca00000000000000000001'
const ID = 'requ00000000000000000001'
const NEXT_YEAR = `${new Date().getFullYear() + 1}-03-14`

const sites = [
  { documentId: SITE, name: 'Casablanca HQ', address: '1 Rue Example', locations: [{ documentId: ROOM, name: 'Atlas room', kind: 'room', capacity: 12 }] },
]

interface Call {
  method: string
  path: string
  body: unknown
}

function savedRequest(data: Record<string, unknown>, status = 'draft') {
  return {
    documentId: ID,
    kind: 'room',
    title: '',
    description: null,
    neededOn: null,
    location: null,
    items: [],
    contactName: null,
    contactEmail: null,
    contactPhone: null,
    tags: [],
    watchers: [],
    status,
    lastNote: null,
    history: [],
    reviewer: null,
    comments: [],
    access: 'owner',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...data,
  }
}

let calls: Call[] = []
let saved: Record<string, unknown> = {}
/** Answers the next matching call with this error instead (`PUT` → body). */
let failNext: { method: string; body: unknown } | null = null

function fakeStrapi() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init)
    const url = new URL(request.url)
    const body = request.method === 'GET' ? undefined : await request.text().then((text) => (text ? JSON.parse(text) : undefined))
    calls.push({ method: request.method, path: url.pathname, body })
    if (failNext && failNext.method === request.method) {
      const error = failNext.body
      failNext = null
      return Response.json(error, { status: 400 })
    }
    const data = (body as { data?: Record<string, unknown> } | undefined)?.data ?? {}
    saved = { ...saved, ...data }
    const status = url.pathname.endsWith('/submit') ? 'submitted' : 'draft'
    return Response.json({ data: savedRequest(saved, status) })
  })
}

function renderStepper(values: RequestFormValues = { ...emptyFormValues, contactName: 'Ada', contactEmail: 'ada@example.com' }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  queryClient.setQueryData(requestQueries.sites().queryKey, { data: sites } as never)
  queryClient.setQueryData(requestQueries.equipment().queryKey, { data: [] } as never)
  queryClient.setQueryData(requestQueries.tags().queryKey, { data: [{ documentId: 'tag0000000000000000000001', name: 'Meetups', slug: 'meetups' }] } as never)

  const rootRoute = createRootRoute({
    component: () => (
      <NuqsAdapter>
        <Outlet />
      </NuqsAdapter>
    ),
  })
  const newRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/requests/new',
    component: () => <RequestStepper request={null} values={values} step="kind" submitLabel="Submit request" syncId />,
  })
  const detailRoute = createRoute({ getParentRoute: () => rootRoute, path: '/requests/$documentId', component: () => <p>Detail page</p> })
  const router = createRouter({
    routeTree: rootRoute.addChildren([newRoute, detailRoute]),
    history: createMemoryHistory({ initialEntries: ['/requests/new'] }),
  })
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }))

beforeEach(() => {
  calls = []
  saved = {}
  failNext = null
  vi.stubGlobal('fetch', fakeStrapi())
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.sessionStorage.clear()
})

describe('the request stepper', () => {
  it('validates, saves a draft at each step, reviews and submits', async () => {
    const router = renderStepper()

    // Kind: validated before anything is sent.
    expect(await screen.findByText('What do you need?')).toBeTruthy()
    next()
    expect(await screen.findByText('Choose what you need')).toBeTruthy()
    expect(calls).toHaveLength(0)

    fireEvent.click(screen.getByRole('radio', { name: /Book a meeting room/ }))
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Quarterly planning' } })
    fireEvent.click(screen.getByRole('button', { name: 'Meetups' }))
    next()

    // The first save creates the draft; its id goes in the URL.
    expect(await screen.findByText('The details')).toBeTruthy()
    expect(calls[0]).toMatchObject({
      method: 'POST',
      path: '/api/workflow-example/requests',
      body: { data: { kind: 'room', title: 'Quarterly planning', description: '', tags: ['tag0000000000000000000001'] } },
    })
    await waitFor(() => expect(router.state.location.search).toMatchObject({ id: ID, step: 'details' }))

    // Details: a room needs a site and a location from that site.
    fireEvent.change(screen.getByLabelText(/Needed on/), { target: { value: NEXT_YEAR } })
    next()
    expect(await screen.findByText('Choose a site')).toBeTruthy()
    expect((screen.getByLabelText(/Location/) as HTMLSelectElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/Site/), { target: { value: SITE } })
    fireEvent.change(screen.getByLabelText(/Location/), { target: { value: ROOM } })
    next()

    expect(await screen.findByText('Who to contact')).toBeTruthy()
    expect(calls[1]).toMatchObject({
      method: 'PUT',
      path: `/api/workflow-example/requests/${ID}`,
      body: { data: { neededOn: NEXT_YEAR, location: ROOM, items: [] } },
    })

    // Contact: the defaults come from the account; a field error from Strapi lands on its field.
    expect((screen.getByLabelText(/Email/) as HTMLInputElement).value).toBe('ada@example.com')
    failNext = {
      method: 'PUT',
      body: { data: null, error: { status: 400, name: 'ValidationError', message: 'Invalid', details: { errors: [{ path: ['watchers', 0], message: 'No account uses this email' }] } } },
    }
    fireEvent.change(screen.getByLabelText(/Watchers/), { target: { value: 'nobody@example.com' } })
    fireEvent.keyDown(screen.getByLabelText(/Watchers/), { key: 'Enter' })
    next()
    expect(await screen.findByText('No account uses this email')).toBeTruthy()
    expect(screen.getByText('Who to contact')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Remove nobody@example.com' }))
    next()

    // Review: everything, with a way back to each step.
    expect(await screen.findByText('Review and submit')).toBeTruthy()
    const details = screen.getByRole('region', { name: 'Details' })
    expect(within(details).getByText('Atlas room, Casablanca HQ')).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'Request' })).getByText('Meetups')).toBeTruthy()

    // Edit returns to Review with "Save and review".
    fireEvent.click(screen.getByRole('button', { name: 'Edit request' }))
    expect(await screen.findByText('What do you need?')).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Quarterly planning, 12 people' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save and review' }))
    expect(await screen.findByText('Review and submit')).toBeTruthy()
    expect(screen.getByText('Quarterly planning, 12 people')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }))
    expect(await screen.findByText('Detail page')).toBeTruthy()
    expect(calls.at(-1)).toMatchObject({ method: 'POST', path: `/api/workflow-example/requests/${ID}/submit` })
    expect(router.state.location.pathname).toBe(`/requests/${ID}`)
  }, 20_000) // many steps of real typing: slow on a busy CI runner

  it('goes back keeping the values', async () => {
    renderStepper()
    fireEvent.click(await screen.findByRole('radio', { name: /Propose an event/ }))
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Design meetup' } })
    next()
    expect(await screen.findByText('The details')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByText('What do you need?')).toBeTruthy()
    expect((screen.getByLabelText(/Title/) as HTMLInputElement).value).toBe('Design meetup')
    expect((screen.getByRole('radio', { name: /Propose an event/ }) as HTMLInputElement).checked).toBe(true)
  })

  it('sends a refused submit back to the step with the problem', async () => {
    const values: RequestFormValues = {
      ...emptyFormValues,
      kind: 'room',
      title: 'Planning',
      neededOn: NEXT_YEAR,
      site: SITE,
      location: ROOM,
      contactName: 'Ada',
      contactEmail: 'ada@example.com',
    }
    saved = { title: 'Planning' }
    const rootRoute = createRootRoute({
      component: () => (
        <NuqsAdapter>
          <Outlet />
        </NuqsAdapter>
      ),
    })
    const route = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => <RequestStepper request={savedRequest({ title: 'Planning' }) as never} values={values} step="review" submitLabel="Submit request" />,
    })
    const router = createRouter({ routeTree: rootRoute.addChildren([route]), history: createMemoryHistory({ initialEntries: ['/'] }) })
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
    client.setQueryData(requestQueries.sites().queryKey, { data: sites } as never)
    client.setQueryData(requestQueries.equipment().queryKey, { data: [] } as never)
    client.setQueryData(requestQueries.tags().queryKey, { data: [] } as never)
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Review and submit')).toBeTruthy()
    failNext = {
      method: 'POST',
      body: { data: null, error: { status: 400, name: 'ValidationError', message: 'Invalid', details: { errors: [{ path: ['neededOn'], message: 'The date must be today or later' }] } } },
    }
    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }))
    expect(await screen.findByText('The details')).toBeTruthy()
    expect(await screen.findByText('The date must be today or later')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save and review' })).toBeTruthy()
  })
})
