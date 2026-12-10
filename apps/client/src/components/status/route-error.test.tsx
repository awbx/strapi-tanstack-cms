// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { errorStatus, isStaleChunkError, RouteError } from './route-error'

const reported = vi.hoisted(() => [] as unknown[])
vi.mock('@/lib/error-tracking', () => ({ reportError: (error: unknown) => reported.push(error) }))

const strapiError = (status: number, name: string, message = name) => ({
  data: null,
  error: { status, name, message, details: {} },
})

/** A page whose loader fails with `error`, under the app's default error boundary. */
function renderFailingPage(error: unknown) {
  const rootRoute = createRootRoute({ component: Outlet })
  const page = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    loader: () => {
      throw error
    },
    component: () => <p>loaded</p>,
  })
  const home = createRoute({ getParentRoute: () => rootRoute, path: '/auth/sign-in', component: () => null })
  const router = createRouter({
    routeTree: rootRoute.addChildren([page, home]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
    defaultErrorComponent: RouteError,
  })
  render(<RouterProvider router={router} />)
}

afterEach(() => {
  cleanup()
  reported.length = 0
})

describe('errorStatus', () => {
  it('reads Strapi error bodies, errors with a status, and their cause', () => {
    expect(errorStatus(strapiError(403, 'ForbiddenError'))).toBe(403)
    expect(errorStatus(Object.assign(new Error('x'), { status: 401 }))).toBe(401)
    expect(errorStatus(new Error('wrapped', { cause: strapiError(404, 'NotFoundError') }))).toBe(404)
    expect(errorStatus(new Error('boom'))).toBeUndefined()
    expect(errorStatus(null)).toBeUndefined()
  })
})

describe('isStaleChunkError', () => {
  it('recognises failed chunk loads in Chromium, Firefox and Safari', () => {
    expect(isStaleChunkError(new TypeError('Failed to fetch dynamically imported module: /assets/a.js'))).toBe(true)
    expect(isStaleChunkError(new TypeError('error loading dynamically imported module: /assets/a.js'))).toBe(true)
    expect(isStaleChunkError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isStaleChunkError(new Error('database is down'))).toBe(false)
    expect(isStaleChunkError({ error: { status: 500 } })).toBe(false)
  })
})

describe('RouteError', () => {
  it('says what a 403 means, instead of "Forbidden", and does not report it', async () => {
    renderFailingPage(strapiError(403, 'ForbiddenError', 'Forbidden'))
    expect(await screen.findByText("You don't have access to this page")).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Go to the home page' })).toBeTruthy()
    expect(reported).toEqual([])
  })

  it('a 404 is "Page not found"', async () => {
    renderFailingPage(strapiError(404, 'NotFoundError'))
    expect(await screen.findByText('Page not found')).toBeTruthy()
    expect(reported).toEqual([])
  })

  it('a 401 asks to sign in', async () => {
    renderFailingPage(strapiError(401, 'UnauthorizedError'))
    expect(await screen.findByText('Sign in to continue')).toBeTruthy()
  })

  it('a page chunk that failed to load (redeploy, dev re-bundle) offers a reload, unreported', async () => {
    renderFailingPage(new TypeError('Failed to fetch dynamically imported module: http://dev.test/src/routes/index.tsx?tsr-split=component'))
    expect(await screen.findByText('A new version of the site is available')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeTruthy()
    expect(reported).toEqual([])
  })

  it('anything else offers a retry, and is reported', async () => {
    const error = new Error('database is down')
    renderFailingPage(error)
    expect(await screen.findByText('Something went wrong')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
    expect(reported).toContain(error)
  })
})
