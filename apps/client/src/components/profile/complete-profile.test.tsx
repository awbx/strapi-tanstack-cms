// @vitest-environment jsdom
import type { SessionUser } from '@cms/strapi-client/auth'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NuqsAdapter } from 'nuqs/adapters/tanstack-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { StepperProgress } from '@/components/stepper/stepper-progress'

import { CompleteProfile, profileDraftKey, profileEntries } from './complete-profile'
import { profileFormValues, suggestUsername } from './profile-fields'

const updateProfile = vi.fn()

vi.mock('@/lib/auth/client', () => ({
  authClient: {
    updateProfile: (input: unknown) => updateProfile(input),
    sessionQueryKey: ['get', '/auth/me', { session: true }],
  },
}))

const user: SessionUser = {
  id: 42,
  documentId: 'u42',
  username: 'user212600000000',
  email: 'profile-agent@example.com',
  provider: 'local',
  confirmed: true,
  blocked: false,
  createdAt: '',
  updatedAt: '',
  role: { type: 'member', name: 'Member' },
  firstName: null,
  lastName: null,
  language: null,
  profileCompletedAt: null,
}

function renderFlow(onComplete = vi.fn()) {
  const queryClient = new QueryClient()
  const rootRoute = createRootRoute({
    component: () => (
      <QueryClientProvider client={queryClient}>
        <NuqsAdapter>
          <Outlet />
        </NuqsAdapter>
      </QueryClientProvider>
    ),
  })
  const page = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => (
      <CompleteProfile
        user={user}
        onComplete={onComplete}
        renderProgress={({ entries, handle }) => <StepperProgress label="Profile steps" entries={entries} handle={handle} />}
      />
    ),
  })
  const router = createRouter({ routeTree: rootRoute.addChildren([page]), history: createMemoryHistory({ initialEntries: ['/'] }) })
  render(<RouterProvider router={router} />)
  return { router, onComplete }
}

const heading = (name: string) => screen.findByRole('heading', { name, level: 2 })
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  updateProfile.mockImplementation(async (input: Record<string, unknown>) => ({
    data: { user: { ...user, ...input, profileCompletedAt: input.complete ? '2026-12-10T00:00:00.000Z' : null } },
    error: null,
  }))
})

afterEach(() => {
  cleanup()
  updateProfile.mockReset()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe('complete profile flow', () => {
  it('validates, saves each step to Strapi, reviews and finishes', async () => {
    const { router, onComplete } = renderFlow()

    expect(await heading('About you')).toBeTruthy()
    expect(screen.getByRole('listitem', { current: 'step' }).textContent).toContain('About you')

    // Required fields, announced.
    click('Next')
    expect(await screen.findByText('Enter your first name')).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/First name, Last name/))
    expect(updateProfile).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/First name/), { target: { value: 'Ada' } })
    fireEvent.change(screen.getByLabelText(/Last name/), { target: { value: 'Lovelace' } })
    click(/Suggest one/)
    await waitFor(() => expect((screen.getByLabelText(/Username/) as HTMLInputElement).value).toBe('ada.lovelace'))
    click('Next')

    // Saved, then the next step with focus on its heading.
    const work = await heading('Work')
    expect(updateProfile).toHaveBeenLastCalledWith({ firstName: 'Ada', lastName: 'Lovelace', username: 'ada.lovelace' })
    await waitFor(() => expect(document.activeElement).toBe(work))
    await waitFor(() => expect(router.state.location.search).toMatchObject({ step: 'work' }))

    // Optional step: skipping it saves nothing.
    click('Skip this step')
    expect(await heading('Preferences')).toBeTruthy()
    expect(updateProfile).toHaveBeenCalledTimes(1)

    click('Technology')
    expect(screen.getByRole('button', { name: 'Technology' }).getAttribute('aria-pressed')).toBe('true')
    click('Next')
    expect(await heading('Review')).toBeTruthy()
    expect(updateProfile).toHaveBeenLastCalledWith(expect.objectContaining({ interests: ['technology'], newsletter: false }))
    expect(screen.getByText('Ada Lovelace')).toBeTruthy()
    expect(screen.getByText('Technology')).toBeTruthy()

    click('Finish')
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ profileCompletedAt: '2026-12-10T00:00:00.000Z' })))
    expect(updateProfile).toHaveBeenLastCalledWith({ complete: true })
    // The draft is gone once finished.
    expect(window.localStorage.getItem(profileDraftKey(user.id))).toBeNull()
  })

  it('edits a step from the review and comes back to it', async () => {
    renderFlow()
    await heading('About you')
    fireEvent.change(screen.getByLabelText(/First name/), { target: { value: 'Ada' } })
    fireEvent.change(screen.getByLabelText(/Last name/), { target: { value: 'Lovelace' } })
    click('Next')
    await heading('Work')
    click('Next')
    await heading('Preferences')
    click('Next')
    await heading('Review')

    click('Edit about you')
    await heading('About you')
    fireEvent.change(screen.getByLabelText(/First name/), { target: { value: 'Augusta' } })
    click('Save and review')
    await heading('Review')
    expect(screen.getByText('Augusta Lovelace')).toBeTruthy()
  })

  it("shows Strapi's field errors and stays on the step", async () => {
    updateProfile.mockResolvedValueOnce({
      data: null,
      error: {
        data: null,
        error: {
          status: 400,
          name: 'ValidationError',
          message: 'This username is taken. Try another one.',
          details: { errors: [{ path: ['username'], message: 'This username is taken. Try another one.' }] },
        },
      },
    })
    renderFlow()
    await heading('About you')
    fireEvent.change(screen.getByLabelText(/First name/), { target: { value: 'Ada' } })
    fireEvent.change(screen.getByLabelText(/Last name/), { target: { value: 'Lovelace' } })
    click('Next')
    expect(await screen.findByText('This username is taken. Try another one.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'About you', level: 2 })).toBeTruthy()
  })

  it('resumes at the step it was on after a reload', async () => {
    renderFlow()
    await heading('About you')
    fireEvent.change(screen.getByLabelText(/First name/), { target: { value: 'Ada' } })
    fireEvent.change(screen.getByLabelText(/Last name/), { target: { value: 'Lovelace' } })
    click('Next')
    await heading('Work')
    await waitFor(() => expect(window.localStorage.getItem(profileDraftKey(user.id))).toContain('Lovelace'), { timeout: 2000 })
    cleanup()

    renderFlow()
    expect(await heading('Work')).toBeTruthy()
  })
})

describe('profile helpers', () => {
  it('suggests a username from the names', () => {
    expect(suggestUsername('Ada', 'Lovelace')).toBe('ada.lovelace')
    expect(suggestUsername('Zoë', "O'Brien")).toBe('zoe.obrien')
  })

  it('step states: done once passed, locked until the required step validates', () => {
    const values = profileFormValues(user)
    expect(profileEntries(values, 'about', 0).map((e) => e.state)).toEqual(['active', 'locked', 'locked', 'locked'])
    const filled = { ...values, firstName: 'Ada', lastName: 'Lovelace' }
    expect(profileEntries(filled, 'preferences', 2).map((e) => e.state)).toEqual(['done', 'done', 'active', 'todo'])
  })
})
