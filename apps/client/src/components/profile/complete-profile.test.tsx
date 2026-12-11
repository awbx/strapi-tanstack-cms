// @vitest-environment jsdom
import type { SessionUser } from '@cms/strapi-client/auth'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { StepperProgress } from '@/components/stepper/stepper-progress'
import { getTranslator } from '@/lib/i18n/translate'
import { resolveProfileStep, type ProfileStepId, type ProfileStepInput } from '@/lib/auth/profile'

import { CompleteProfile, profileEntries, type CompleteProfileProps } from './complete-profile'
import { suggestUsername } from './profile-fields'

const en = getTranslator('en')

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

/** Strapi behind the server function: keeps what each step saved. */
let stored: SessionUser
const save = vi.fn<CompleteProfileProps['save']>()

/**
 * The page around the flow, as the route does it: the step comes from the
 * "URL" (state here), the user from the "loader" (what was saved).
 */
function Page({ initialStep, onComplete }: { initialStep?: ProfileStepId; onComplete: CompleteProfileProps['onComplete'] }) {
  const [search, setSearch] = useState<{ step?: ProfileStepId; edit?: boolean }>({ step: initialStep })
  const step = resolveProfileStep(stored, search.step)
  return (
    <>
      <div data-testid="url">{`step=${step}${search.edit ? '&edit=true' : ''}`}</div>
      <CompleteProfile
        user={stored}
        language="fr"
        step={step}
        edit={Boolean(search.edit)}
        goTo={(to, options) => setSearch({ step: to, edit: options?.edit })}
        save={save}
        onComplete={onComplete}
        renderProgress={({ entries, handle }) => <StepperProgress label="Profile steps" entries={entries} handle={handle} />}
      />
    </>
  )
}

function renderFlow(initialStep?: ProfileStepId) {
  const onComplete = vi.fn()
  render(<Page initialStep={initialStep} onComplete={onComplete} />)
  return { onComplete }
}

const heading = (name: string) => screen.findByRole('heading', { name, level: 2 })
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const url = () => screen.getByTestId('url').textContent

beforeEach(() => {
  stored = { ...user }
  save.mockImplementation(async (input: ProfileStepInput) => {
    stored = {
      ...stored,
      ...input.values,
      ...(input.step === 'review' ? { profileCompletedAt: '2026-12-10T00:00:00.000Z' } : {}),
    } as SessionUser
    return { data: { user: stored, step: input.step }, error: null }
  })
})

afterEach(() => {
  cleanup()
  save.mockReset()
})

describe('complete profile flow', () => {
  it('validates, saves each step on the server, reviews and finishes', async () => {
    const { onComplete } = renderFlow()

    expect(await heading('About you')).toBeTruthy()
    expect(screen.getByRole('listitem', { current: 'step' }).textContent).toContain('About you')

    // Required fields, announced.
    click('Next')
    expect(await screen.findByText('Enter your first name')).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/First name, Last name/))
    expect(save).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/First name/), { target: { value: 'Ada' } })
    fireEvent.change(screen.getByLabelText(/Last name/), { target: { value: 'Lovelace' } })
    click(/Suggest one/)
    await waitFor(() => expect((screen.getByLabelText(/Username/) as HTMLInputElement).value).toBe('ada.lovelace'))
    click('Next')

    // Saved, then the next step's URL, with focus on its heading.
    const work = await heading('Work')
    expect(save).toHaveBeenLastCalledWith({ step: 'about', values: { firstName: 'Ada', lastName: 'Lovelace', username: 'ada.lovelace' } })
    expect(url()).toBe('step=work')
    await waitFor(() => expect(document.activeElement).toBe(work))

    // Optional step: skipping it saves nothing.
    click('Skip this step')
    expect(await heading('Preferences')).toBeTruthy()
    expect(save).toHaveBeenCalledTimes(1)

    // The language a new profile starts with comes from the server (Accept-Language).
    click('Technology')
    expect(screen.getByRole('button', { name: 'Technology' }).getAttribute('aria-pressed')).toBe('true')
    click('Next')
    expect(await heading('Review')).toBeTruthy()
    expect(save).toHaveBeenLastCalledWith({ step: 'preferences', values: { language: 'fr', interests: ['technology'], newsletter: false } })
    expect(screen.getByText('Ada Lovelace')).toBeTruthy()
    expect(screen.getByText('Technology')).toBeTruthy()

    click('Finish')
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ profileCompletedAt: '2026-12-10T00:00:00.000Z' })))
    expect(save).toHaveBeenLastCalledWith({ step: 'review' })
  })

  it('edits a step from the review and comes back to it', async () => {
    stored = { ...user, firstName: 'Ada', lastName: 'Lovelace', language: 'en' }
    renderFlow()
    expect(await heading('Review')).toBeTruthy()

    click('Edit about you')
    await heading('About you')
    expect(url()).toBe('step=about&edit=true')
    fireEvent.change(screen.getByLabelText(/First name/), { target: { value: 'Augusta' } })
    click('Save and review')
    await heading('Review')
    expect(screen.getByText('Augusta Lovelace')).toBeTruthy()
  })

  it("shows Strapi's field errors and stays on the step", async () => {
    save.mockResolvedValueOnce({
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
    renderFlow()
    await heading('About you')
    fireEvent.change(screen.getByLabelText(/First name/), { target: { value: 'Ada' } })
    fireEvent.change(screen.getByLabelText(/Last name/), { target: { value: 'Lovelace' } })
    click('Next')
    expect(await screen.findByText('This username is taken. Try another one.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'About you', level: 2 })).toBeTruthy()
    expect(url()).toBe('step=about')
  })

  it('opens at the step in the URL with the saved values, or at the first one not answered', async () => {
    stored = { ...user, firstName: 'Ada', lastName: 'Lovelace', jobTitle: 'Analyst', company: 'Acme' }
    renderFlow('work')
    expect(await heading('Work')).toBeTruthy()
    expect((screen.getByLabelText(/Job title/) as HTMLInputElement).value).toBe('Analyst')
    expect((screen.getByLabelText(/Company/) as HTMLInputElement).value).toBe('Acme')
    cleanup()

    // No ?step=: about and work are answered, so preferences.
    renderFlow()
    expect(await heading('Preferences')).toBeTruthy()
    cleanup()

    // A step that is not reachable yet: back to the first incomplete one.
    stored = { ...user }
    renderFlow('review')
    expect(await heading('About you')).toBeTruthy()
  })

  it('renders the step and its saved values on the server (no draft to wait for)', () => {
    stored = { ...user, firstName: 'Ada', lastName: 'Lovelace', jobTitle: 'Analyst', company: 'Acme', teamSize: 'large' }
    const html = renderToString(<Page initialStep="work" onComplete={vi.fn()} />)
    expect(html).toContain('>Work</h2>')
    expect(html).toMatch(/name="jobTitle"[^>]*value="Analyst"|value="Analyst"[^>]*name="jobTitle"/)
    expect(html).toContain('value="Acme"')
    // The select's label too (Radix only mirrors it from the list once mounted).
    expect(html).toContain('51–250 people')
    expect(html).toContain('aria-current="step"')
  })
})

describe('profile helpers', () => {
  it('suggests a username from the names', () => {
    expect(suggestUsername('Ada', 'Lovelace')).toBe('ada.lovelace')
    expect(suggestUsername('Zoë', "O'Brien")).toBe('zoe.obrien')
  })

  it('step states: done when saved, locked until the required steps are saved', () => {
    expect(profileEntries(user, 'about', en).map((e) => e.state)).toEqual(['active', 'locked', 'locked', 'locked'])
    const about = { ...user, firstName: 'Ada', lastName: 'Lovelace' }
    expect(profileEntries(about, 'work', en).map((e) => e.state)).toEqual(['done', 'active', 'todo', 'locked'])
    const saved = { ...about, language: 'en' as const }
    expect(profileEntries(saved, 'preferences', en).map((e) => e.state)).toEqual(['done', 'done', 'active', 'todo'])
  })
})
