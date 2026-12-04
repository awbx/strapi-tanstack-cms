// @vitest-environment jsdom
import { type Flow, type OnReturn, type s, type State, useFormity } from '@formity/react'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NuqsAdapter } from 'nuqs/adapters/tanstack-router'
import { useCallback, useMemo, useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { TextField } from '@/components/forms/fields/text'

import { usePersistedState } from './hooks/use-persisted-state'
import { useStepHistory } from './hooks/use-step-history'
import { sessionStepperStorage } from './persistence'
import { StepForm } from './step-form'
import { StepperSidebar } from './stepper-sidebar'
import { type StepDefinition, sidebarEntries } from './steps'
import type { StepComponentProps, StepParams, StepperHandle, StepRender } from './types'

/* A two-step flow built from the stepper blocks, the way a page would. */

const nameSchema = z.object({ name: z.string().min(1, 'Enter your name') })
const emailSchema = z.object({ email: z.email('Enter a valid email') })
type NameValues = z.infer<typeof nameSchema>
type EmailValues = z.infer<typeof emailSchema>

type DemoId = 'name' | 'email'
const stepIds = ['name', 'email'] as const
type DemoInputs = { name: string; email: string }
type DemoParams = StepParams<DemoInputs, DemoId>
type Payload = { name: string; email: string }

type DemoSchema = {
  render: StepRender<DemoId>
  struct: [s.Jump<s.Form<NameValues>>, s.Jump<s.Form<EmailValues>>, s.Return<Payload>]
  inputs: DemoInputs
  params: DemoParams
}

const inputs: DemoInputs = { name: '', email: '' }
const STORAGE_KEY = 'stepper:test'

const stepDefinitions: StepDefinition<DemoInputs, DemoId>[] = [
  { id: 'name', label: 'Name', schema: nameSchema },
  { id: 'email', label: 'Email', schema: emailSchema },
]

function NameStep(props: StepComponentProps<NameValues, DemoInputs, DemoId>) {
  return (
    <StepForm title="Your name" schema={nameSchema} defaultValues={props.fields} isFirst {...props}>
      {(form) => <TextField control={form.control} name="name" label="Name" />}
    </StepForm>
  )
}

function EmailStep(props: StepComponentProps<EmailValues, DemoInputs, DemoId>) {
  return (
    <StepForm title="Your email" schema={emailSchema} defaultValues={props.fields} submitLabel="Finish" {...props}>
      {(form) => <TextField control={form.control} name="email" label="Email" type="email" />}
    </StepForm>
  )
}

const flow: Flow<DemoSchema> = [
  {
    jump: {
      id: 'name',
      at: {
        form: {
          fields: (values) => ({ name: [values.name, []] }),
          render: (args) => ({ id: 'name', node: <NameStep {...args} /> }),
        },
      },
    },
  },
  {
    jump: {
      id: 'email',
      at: {
        form: {
          fields: (values) => ({ email: [values.email, []] }),
          render: (args) => ({ id: 'email', node: <EmailStep {...args} /> }),
        },
      },
    },
  },
  { return: (values) => ({ name: values.name, email: values.email }) },
]

function DemoStepper({ onDone }: { onDone: (payload: Payload) => void }) {
  const storage = useMemo(() => sessionStepperStorage(1), [])
  const { session, save, clear } = usePersistedState({ key: STORAGE_KEY, storage })
  if (!session) return <p>Loading…</p>
  return (
    <DemoFlow
      key={session.id}
      resume={session.state}
      onPersist={save}
      onReturn={(payload) => {
        clear()
        onDone(payload)
      }}
    />
  )
}

function DemoFlow({ resume, onPersist, onReturn }: { resume: State | null; onPersist: (state: State) => void; onReturn: OnReturn<DemoSchema> }) {
  const handle = useRef<StepperHandle<DemoId>>(null)
  const [values, setValues] = useState<DemoInputs>(() => ({ ...inputs, ...(resume?.points.at(-1)?.values as Partial<DemoInputs>) }))
  const onValuesChange = useCallback((patch: Partial<DemoInputs>) => setValues((previous) => ({ ...previous, ...patch })), [])
  const historyRef = useRef<{ track: (state: State) => void; goBack: () => boolean } | null>(null)

  const params = useMemo<DemoParams>(
    () => ({
      onValuesChange,
      onPersist: (state) => {
        historyRef.current?.track(state)
        onPersist(state)
      },
      goBack: () => historyRef.current?.goBack() ?? false,
      handle,
    }),
    [onValuesChange, onPersist],
  )

  const rendered = useFormity<DemoSchema>({ flow, inputs, params, initialState: resume ?? undefined, onReturn })
  const history = useStepHistory({ render: rendered, stepIds, handle, resume, storageKey: STORAGE_KEY })
  historyRef.current = history

  return (
    <div>
      <StepperSidebar title="Steps" entries={sidebarEntries(stepDefinitions, values, rendered.id)} handle={handle} />
      {rendered.node}
    </div>
  )
}

function renderInRouter(onDone: (payload: Payload) => void) {
  const rootRoute = createRootRoute({
    component: () => (
      <NuqsAdapter>
        <Outlet />
      </NuqsAdapter>
    ),
  })
  const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: () => <DemoStepper onDone={onDone} /> })
  const router = createRouter({ routeTree: rootRoute.addChildren([indexRoute]), history: createMemoryHistory({ initialEntries: ['/'] }) })
  render(<RouterProvider router={router} />)
  return router
}

afterEach(() => {
  cleanup()
  window.sessionStorage.clear()
})

describe('stepper', () => {
  it('validates each step, records it in the URL, goes back and finishes', async () => {
    const onDone = vi.fn()
    const router = renderInRouter(onDone)

    // Step 1 validates before moving on.
    expect(await screen.findByText('Your name')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Enter your name')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ada' } })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))

    // Step 2, in the URL, with step 1 done in the sidebar.
    expect(await screen.findByText('Your email')).toBeTruthy()
    await waitFor(() => expect(router.state.location.search).toMatchObject({ step: 'email' }))
    expect(screen.getByRole('button', { name: /Name/ }).hasAttribute('disabled')).toBe(false)

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'not-an-email' } })
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }))
    expect(await screen.findByText('Enter a valid email')).toBeTruthy()

    // Back (through browser history) restores step 1 with its answer.
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByText('Your name')).toBeTruthy()
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Ada')

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Your email')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }))

    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ name: 'Ada', email: 'ada@example.com' }))
  })

  it('resumes a saved draft', async () => {
    renderInRouter(vi.fn())
    expect(await screen.findByText('Your name')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Grace' } })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Your email')).toBeTruthy()
    // The draft is written on a debounce.
    await waitFor(() => expect(window.sessionStorage.getItem(STORAGE_KEY)).toContain('Grace'), { timeout: 2000 })
    cleanup()

    renderInRouter(vi.fn())
    expect(await screen.findByText('Your email')).toBeTruthy()
  })
})
