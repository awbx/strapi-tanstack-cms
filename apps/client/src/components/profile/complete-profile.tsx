import type { SessionUser } from '@cms/strapi-client/auth'
import {
  profileAboutSchema,
  profilePreferencesSchema,
  profileWorkSchema,
  type ProfileAbout,
  type ProfileForm,
  type ProfilePreferences,
  type ProfileUpdate,
  type ProfileWork,
} from '@cms/strapi-schemas/auth'
import { type Flow, type OnReturn, type s, type State, useFormity } from '@formity/react'
import { useQueryClient } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FieldValues, UseFormReturn } from 'react-hook-form'
import { z } from 'zod'

import { setAuthError } from '@/components/auth/form-errors'
import { clearHistoryMirror, useStepHistory } from '@/components/stepper/hooks/use-step-history'
import { usePersistedState } from '@/components/stepper/hooks/use-persisted-state'
import { localStepperStorage } from '@/components/stepper/persistence'
import { defaultStepFooterLabels } from '@/components/stepper/step-footer'
import { StepForm } from '@/components/stepper/step-form'
import { type EntryState, reachableStep, type SidebarEntry, type StepDefinition } from '@/components/stepper/steps'
import type { StepComponentProps, StepParams, StepperHandle, StepRender } from '@/components/stepper/types'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { authClient } from '@/lib/auth/client'

import {
  AboutFields,
  browserLanguage,
  FIELD_LABELS,
  PreferencesFields,
  profileFormValues,
  profileSummary,
  WorkFields,
} from './profile-fields'

/*
 * "Complete your profile": four steps on the Formity stepper (components/
 * stepper). Each step is saved to Strapi (`PUT /auth/profile`) when it is
 * submitted, so the answers survive a reload or another device; the flow's
 * position is kept as a local draft (and in the URL, `?step=`). Finishing
 * asks Strapi to mark the profile complete.
 */

export type ProfileStepId = 'about' | 'work' | 'preferences' | 'review'
export const PROFILE_STEP_IDS = ['about', 'work', 'preferences', 'review'] as const

/** Bump when the steps change: an older draft then starts over (its answers are in Strapi anyway). */
const FLOW_VERSION = 1

const reviewSchema = z.object({})
type Review = z.infer<typeof reviewSchema>

export const PROFILE_STEPS: StepDefinition<ProfileForm, ProfileStepId>[] = [
  { id: 'about', label: 'About you', schema: profileAboutSchema },
  { id: 'work', label: 'Work', schema: profileWorkSchema },
  { id: 'preferences', label: 'Preferences', schema: profilePreferencesSchema },
  { id: 'review', label: 'Review', schema: reviewSchema },
]

type Params = StepParams<ProfileForm, ProfileStepId> & {
  /** The step the review sent the user to edit, or null. */
  editing: ProfileStepId | null
  setEditing: (id: ProfileStepId | null) => void
  /** Saves a step to Strapi; field errors go on `form`. */
  save: <T extends FieldValues>(patch: ProfileUpdate, form: UseFormReturn<T, object, T>) => Promise<boolean>
}

type ProfileSchema = {
  render: StepRender<ProfileStepId>
  struct: [
    s.Jump<s.Form<ProfileAbout>>,
    s.Jump<s.Form<ProfileWork>>,
    s.Jump<s.Form<ProfilePreferences>>,
    s.Jump<s.Form<Review>>,
    s.Return<{ done: true }>,
  ]
  inputs: ProfileForm
  params: Params
}

const footerLabels = { ...defaultStepFooterLabels, skip: 'Skip this step', loading: 'Saving…' }

function AboutStep(props: StepComponentProps<ProfileAbout, ProfileForm, ProfileStepId>) {
  const params = props.params as Params
  return (
    <StepForm
      title="About you"
      description="Your name, and the username others see. Only your username is public."
      schema={profileAboutSchema}
      defaultValues={props.fields}
      isFirst
      edit={params.editing === 'about'}
      reviewId="review"
      labels={footerLabels}
      fieldLabels={FIELD_LABELS}
      onStepSubmit={(values, form) => params.save(values, form)}
      {...props}
    >
      {(form) => <AboutFields form={form} />}
    </StepForm>
  )
}

function WorkStep(props: StepComponentProps<ProfileWork, ProfileForm, ProfileStepId>) {
  const params = props.params as Params
  return (
    <StepForm
      title="Work"
      description="Optional. It helps us pick what to show you first."
      schema={profileWorkSchema}
      defaultValues={props.fields}
      edit={params.editing === 'work'}
      reviewId="review"
      labels={footerLabels}
      fieldLabels={FIELD_LABELS}
      skippable={params.editing !== 'work'}
      onStepSubmit={(values, form) => params.save(values, form)}
      {...props}
    >
      {(form) => <WorkFields form={form} />}
    </StepForm>
  )
}

function PreferencesStep(props: StepComponentProps<ProfilePreferences, ProfileForm, ProfileStepId>) {
  const params = props.params as Params
  return (
    <StepForm
      title="Preferences"
      description="The language you read Acme in, what you care about, and whether we may write to you."
      schema={profilePreferencesSchema}
      defaultValues={props.fields}
      edit={params.editing === 'preferences'}
      reviewId="review"
      labels={footerLabels}
      fieldLabels={FIELD_LABELS}
      onStepSubmit={(values, form) => params.save(values, form)}
      {...props}
    >
      {(form) => <PreferencesFields form={form} />}
    </StepForm>
  )
}

function ReviewStep(props: StepComponentProps<Review, ProfileForm, ProfileStepId>) {
  const params = props.params as Params
  const { setEditing } = params
  // Back on the review: whatever was being edited is done.
  useEffect(() => setEditing(null), [setEditing])
  const values = props.values
  const edit = (id: ProfileStepId) => {
    setEditing(id)
    props.jump(id, {})
  }
  return (
    <StepForm
      title="Review"
      description="Check your answers. You can change any of them later from your account."
      schema={reviewSchema}
      defaultValues={props.fields}
      submitLabel="Finish"
      labels={{ ...footerLabels, loading: 'Finishing…' }}
      onStepSubmit={(_, form) => params.save({ complete: true }, form)}
      {...props}
    >
      {() => (
        <dl className="divide-y rounded-xl border md:col-span-2">
          {PROFILE_STEPS.filter((step) => step.id !== 'review').map((step) => (
            <div key={step.id} className="flex items-start gap-4 px-4 py-4 sm:px-5">
              <div className="min-w-0 flex-1 space-y-1">
                <dt className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{step.label}</dt>
                {profileSummary[step.id as Exclude<ProfileStepId, 'review'>](values).map((line, index) => (
                  <dd key={index} className={index === 0 ? 'font-medium break-words' : 'text-muted-foreground text-sm break-words'}>
                    {line}
                  </dd>
                ))}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-primary shrink-0"
                aria-label={`Edit ${step.label.toLowerCase()}`}
                onClick={() => edit(step.id)}
              >
                <Pencil aria-hidden />
                Edit
              </Button>
            </div>
          ))}
        </dl>
      )}
    </StepForm>
  )
}

const pick = <K extends keyof ProfileForm>(values: ProfileForm, keys: readonly K[]) =>
  Object.fromEntries(keys.map((key) => [key, [values[key], []]])) as { [P in K]: [ProfileForm[P], [] ] }

const flow: Flow<ProfileSchema> = [
  {
    jump: {
      id: 'about',
      at: {
        form: {
          fields: (values) => pick(values, ['firstName', 'lastName', 'username'] as const),
          render: (args) => ({ id: 'about', node: <AboutStep {...args} /> }),
        },
      },
    },
  },
  {
    jump: {
      id: 'work',
      at: {
        form: {
          fields: (values) => pick(values, ['jobTitle', 'company', 'teamSize'] as const),
          render: (args) => ({ id: 'work', node: <WorkStep {...args} /> }),
        },
      },
    },
  },
  {
    jump: {
      id: 'preferences',
      at: {
        form: {
          fields: (values) => pick(values, ['language', 'newsletter', 'interests'] as const),
          render: (args) => ({ id: 'preferences', node: <PreferencesStep {...args} /> }),
        },
      },
    },
  },
  {
    jump: {
      id: 'review',
      at: {
        form: {
          fields: () => ({}),
          render: (args) => ({ id: 'review', node: <ReviewStep {...args} /> }),
        },
      },
    },
  },
  // The values themselves are already in Strapi (saved per step); the page only needs to know it is done.
  { return: () => ({ done: true as const }) },
]

/** The draft key: per user, so another account on this browser starts fresh. */
export const profileDraftKey = (userId: number) => `profile:complete:${userId}`

/** Step states: answered steps the user has been past are done; the rest open once the earlier ones validate. */
export function profileEntries(values: ProfileForm, current: ProfileStepId, furthest: number): SidebarEntry<ProfileStepId>[] {
  const active = PROFILE_STEP_IDS.indexOf(current)
  const reachable = reachableStep(PROFILE_STEPS, values)
  return PROFILE_STEPS.map((step, index) => {
    let state: EntryState
    if (index === active) state = 'active'
    else if (index > reachable) state = 'locked'
    else if (index <= furthest && step.schema.safeParse(values).success) state = 'done'
    else state = 'todo'
    return { id: step.id, label: step.label, state }
  })
}

interface CompleteProfileProps {
  user: SessionUser
  /** Called once the profile is complete (Strapi has set `profileCompletedAt`). */
  onComplete: (user: SessionUser) => void | Promise<void>
  /** Renders the step list where the page wants it (a sidebar), next to the form. */
  renderProgress: (progress: { entries: SidebarEntry<ProfileStepId>[]; handle: React.RefObject<StepperHandle<ProfileStepId> | null> }) => React.ReactNode
}

export function CompleteProfile({ user, onComplete, renderProgress }: CompleteProfileProps) {
  const storage = useMemo(() => localStepperStorage(FLOW_VERSION), [])
  const key = profileDraftKey(user.id)
  const { session, save, clear } = usePersistedState({ key, storage })
  // The user as Strapi last answered a save, for onComplete.
  const latest = useRef<SessionUser | null>(null)

  if (!session) {
    return (
      <div aria-busy className="space-y-4 lg:col-span-2" data-testid="profile-loading">
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-2xl" />
      </div>
    )
  }
  return (
    <ProfileFlow
      key={session.id}
      user={user}
      draftKey={key}
      resume={session.state}
      onPersist={save}
      renderProgress={renderProgress}
      onSaved={(saved) => {
        latest.current = saved
      }}
      onReturn={async () => {
        clear()
        clearHistoryMirror(key)
        await onComplete(latest.current ?? user)
      }}
    />
  )
}

function ProfileFlow({
  user,
  draftKey,
  resume,
  onPersist,
  onReturn,
  onSaved,
  renderProgress,
}: {
  user: SessionUser
  onSaved: (user: SessionUser) => void
  draftKey: string
  resume: State | null
  onPersist: (state: State) => void
  onReturn: OnReturn<ProfileSchema>
  renderProgress: CompleteProfileProps['renderProgress']
}) {
  const queryClient = useQueryClient()
  const handle = useRef<StepperHandle<ProfileStepId>>(null)
  const focusHeading = useRef(false)
  const inputs = useMemo(() => profileFormValues(user, browserLanguage()), [user])
  const [values, setValues] = useState<ProfileForm>(() => ({ ...inputs, ...(resume?.points.at(-1)?.values as Partial<ProfileForm>) }))
  const [editing, setEditing] = useState<ProfileStepId | null>(null)
  const onValuesChange = useCallback((patch: Partial<ProfileForm>) => setValues((previous) => ({ ...previous, ...patch })), [])
  const historyRef = useRef<{ track: (state: State) => void; goBack: () => boolean } | null>(null)

  const saveStep = useCallback<Params['save']>(
    async (patch, form) => {
      const { data, error } = await authClient.updateProfile(patch)
      if (error) {
        setAuthError(form, error)
        return false
      }
      onSaved(data.user)
      queryClient.setQueryData(authClient.sessionQueryKey, { user: data.user })
      return true
    },
    [queryClient, onSaved],
  )

  const params = useMemo<Params>(
    () => ({
      onValuesChange,
      onPersist: (state) => {
        historyRef.current?.track(state)
        onPersist(state)
      },
      goBack: () => historyRef.current?.goBack() ?? false,
      handle,
      focusHeading,
      editing,
      setEditing,
      save: saveStep,
    }),
    [onValuesChange, onPersist, editing, saveStep],
  )

  const rendered = useFormity<ProfileSchema>({ flow, inputs, params, initialState: resume ?? undefined, onReturn })
  const history = useStepHistory({ render: rendered, stepIds: PROFILE_STEP_IDS, handle, resume, storageKey: draftKey })
  historyRef.current = history

  // Once the first step is on screen, every later one takes focus as it mounts (not on page load).
  useEffect(() => {
    focusHeading.current = true
  }, [])
  const [furthest, setFurthest] = useState(() => PROFILE_STEP_IDS.indexOf(rendered.id))
  useEffect(() => setFurthest((previous) => Math.max(previous, PROFILE_STEP_IDS.indexOf(rendered.id))), [rendered.id])

  return (
    <>
      {renderProgress({ entries: profileEntries(values, rendered.id, furthest), handle })}
      <div className="min-w-0">{rendered.node}</div>
    </>
  )
}
