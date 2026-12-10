import type { SessionUser } from '@cms/strapi-client/auth'
import {
  profileAboutSchema,
  profilePreferencesSchema,
  profileWorkSchema,
  type ProfileAbout,
  type ProfileLanguage,
  type ProfilePreferences,
  type ProfileWork,
} from '@cms/strapi-schemas/auth'
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema'
import { Pencil } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import type { DefaultValues, FieldErrors, FieldValues, Resolver, UseFormReturn } from 'react-hook-form'
import { z } from 'zod'

import { setAuthError } from '@/components/auth/form-errors'
import { SuperForm } from '@/components/forms/super-form'
import { useTypedForm } from '@/components/forms/use-typed-form'
import { defaultStepFooterLabels, StepFooter, type StepFooterLabels } from '@/components/stepper/step-footer'
import { StepLayout } from '@/components/stepper/step-layout'
import type { SidebarEntry } from '@/components/stepper/steps'
import type { StepperHandle } from '@/components/stepper/types'
import { Button } from '@/components/ui/button'
import {
  nextProfileStep,
  previousProfileStep,
  PROFILE_STEP_IDS,
  reachableProfileStep,
  savedSteps,
  type ProfileStepId,
  type ProfileStepInput,
} from '@/lib/auth/profile'
import type { WireAuthResult } from '@/lib/auth/server-fns'

import { AboutFields, FIELD_LABELS, PreferencesFields, profileFormValues, profileSummary, WorkFields } from './profile-fields'

/*
 * "Complete your profile": four steps driven by the URL (`?step=`), rendered
 * on the server from the profile saved in Strapi. Strapi is the draft: each
 * step is saved when it is submitted (`saveProfileStepFn`, a server
 * function), then the page moves to the next step's URL and its loader
 * fetches the saved profile again. Finishing asks Strapi to mark the
 * profile complete.
 *
 * Not on Formity: its state is built by walking the flow from the start,
 * so a server render of an arbitrary step would need a synthesised history.
 * Each step here is one form on the stepper's own parts (StepLayout,
 * StepFooter, StepperProgress); the generic Formity stepper is unchanged.
 */

export const PROFILE_STEP_LABELS: Record<ProfileStepId, string> = {
  about: 'About you',
  work: 'Work',
  preferences: 'Preferences',
  review: 'Review',
}

/**
 * The sidebar: the current step is active; steps the saved profile answers
 * are done; the rest open once the required steps before them are saved.
 */
export function profileEntries(user: SessionUser, current: ProfileStepId): SidebarEntry<ProfileStepId>[] {
  const saved = savedSteps(user)
  const reachable = PROFILE_STEP_IDS.indexOf(reachableProfileStep(user))
  return PROFILE_STEP_IDS.map((id, index) => ({
    id,
    label: PROFILE_STEP_LABELS[id],
    state: id === current ? 'active' : index > reachable ? 'locked' : id !== 'review' && saved[id] ? 'done' : 'todo',
  }))
}

const footerLabels: StepFooterLabels = { ...defaultStepFooterLabels, skip: 'Skip this step', loading: 'Saving…' }

type SaveResult = WireAuthResult<{ user: SessionUser; step: ProfileStepId }>

export interface CompleteProfileProps {
  /** The user as Strapi has them now (the page's loader). */
  user: SessionUser
  /** The language a profile without one starts with (the server reads it from Accept-Language). */
  language: ProfileLanguage
  /** The step on screen (`?step=`, or the first incomplete one). */
  step: ProfileStepId
  /** The review sent the user here: submitting goes back to it. */
  edit?: boolean
  /** Goes to a step (the URL). */
  goTo: (step: ProfileStepId, options?: { edit?: boolean }) => void | Promise<void>
  /** Saves a step on the server. */
  save: (input: ProfileStepInput) => Promise<SaveResult>
  /** A step was saved: the page refreshes what it shows of the user. */
  onSaved?: (user: SessionUser) => void | Promise<void>
  /** The profile is complete (Strapi has set `profileCompletedAt`). */
  onComplete: (user: SessionUser) => void | Promise<void>
  /** Renders the step list where the page wants it (a sidebar), next to the form. */
  renderProgress: (progress: { entries: SidebarEntry<ProfileStepId>[]; handle: RefObject<StepperHandle<ProfileStepId> | null> }) => ReactNode
}

export function CompleteProfile({ user, language, step, edit = false, goTo, save, onSaved, onComplete, renderProgress }: CompleteProfileProps) {
  const values = useMemo(() => profileFormValues(user, language), [user, language])
  // Every step after the first one on screen takes focus as it mounts (not on page load).
  const focusHeading = useRef(false)
  useEffect(() => {
    focusHeading.current = true
  }, [])
  const goToRef = useRef(goTo)
  goToRef.current = goTo
  const handle = useMemo<RefObject<StepperHandle<ProfileStepId>>>(
    () => ({ current: { jump: (id) => void goToRef.current(id), restore: () => {} } }),
    [],
  )

  /** Saves the step; on success, on to the next step (the review after an edit), or done. */
  const submit = async <T extends FieldValues>(input: ProfileStepInput, form: UseFormReturn<T, object, T>) => {
    const { data, error } = await save(input)
    if (error) {
      setAuthError(form, error)
      return false
    }
    await onSaved?.(data.user)
    if (input.step === 'review') await onComplete(data.user)
    else await goTo(edit ? 'review' : nextProfileStep(input.step))
    return true
  }

  const common = {
    focusOnMount: focusHeading.current,
    edit,
    onBack: () => void goTo(previousProfileStep(step)),
  }

  let node: ReactNode
  switch (step) {
    case 'about':
      node = (
        <ProfileStepForm<ProfileAbout>
          {...common}
          title="About you"
          description="Your name, and the username others see. Only your username is public."
          schema={profileAboutSchema}
          defaultValues={{ firstName: values.firstName, lastName: values.lastName, username: values.username }}
          isFirst
          onSubmit={(fields, form) => submit({ step: 'about', values: fields }, form)}
        >
          {(form) => <AboutFields form={form} />}
        </ProfileStepForm>
      )
      break
    case 'work':
      node = (
        <ProfileStepForm<ProfileWork>
          {...common}
          title="Work"
          description="Optional. It helps us pick what to show you first."
          schema={profileWorkSchema}
          defaultValues={{ jobTitle: values.jobTitle, company: values.company, teamSize: values.teamSize }}
          onSkip={edit ? undefined : () => void goTo('preferences')}
          onSubmit={(fields, form) => submit({ step: 'work', values: fields }, form)}
        >
          {(form) => <WorkFields form={form} />}
        </ProfileStepForm>
      )
      break
    case 'preferences':
      node = (
        <ProfileStepForm<ProfilePreferences>
          {...common}
          title="Preferences"
          description="The language you read Acme in, what you care about, and whether we may write to you."
          schema={profilePreferencesSchema}
          defaultValues={{ language: values.language, newsletter: values.newsletter, interests: values.interests }}
          onSubmit={(fields, form) => submit({ step: 'preferences', values: fields }, form)}
        >
          {(form) => <PreferencesFields form={form} />}
        </ProfileStepForm>
      )
      break
    case 'review':
      node = (
        <ProfileStepForm<Record<string, never>>
          {...common}
          edit={false}
          title="Review"
          description="Check your answers. You can change any of them later from your account."
          schema={z.object({}) as unknown as z.ZodType<Record<string, never>, Record<string, never>>}
          defaultValues={{}}
          submitLabel="Finish"
          labels={{ ...footerLabels, loading: 'Finishing…' }}
          onSubmit={(_, form) => submit({ step: 'review' }, form)}
        >
          {() => (
            <dl className="divide-y rounded-xl border md:col-span-2">
              {(['about', 'work', 'preferences'] as const).map((id) => (
                <div key={id} className="flex items-start gap-4 px-4 py-4 sm:px-5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <dt className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{PROFILE_STEP_LABELS[id]}</dt>
                    {profileSummary[id](values).map((line, index) => (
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
                    aria-label={`Edit ${PROFILE_STEP_LABELS[id].toLowerCase()}`}
                    onClick={() => void goTo(id, { edit: true })}
                  >
                    <Pencil aria-hidden />
                    Edit
                  </Button>
                </div>
              ))}
            </dl>
          )}
        </ProfileStepForm>
      )
      break
  }

  return (
    <>
      {renderProgress({ entries: profileEntries(user, step), handle })}
      {/* One form per step: a new step mounts a new form with the saved values. */}
      <div key={step} className="min-w-0">
        {node}
      </div>
    </>
  )
}

interface ProfileStepFormProps<T extends FieldValues> {
  title: string
  description?: string
  schema: z.ZodType<T, T>
  defaultValues: T
  isFirst?: boolean
  edit: boolean
  submitLabel?: string
  labels?: StepFooterLabels
  focusOnMount: boolean
  onBack: () => void
  onSkip?: () => void
  /** After the schema passes: save the step. False stays on the step (the reason is on `form`). */
  onSubmit: (values: T, form: UseFormReturn<T, object, T>) => Promise<boolean>
  children: (form: UseFormReturn<T, object, T>) => ReactNode
}

/** One step: the form, its card (StepLayout) and footer (StepFooter), errors announced. */
function ProfileStepForm<T extends FieldValues>({
  title,
  description,
  schema,
  defaultValues,
  isFirst = false,
  edit,
  submitLabel,
  labels = footerLabels,
  focusOnMount,
  onBack,
  onSkip,
  onSubmit,
  children,
}: ProfileStepFormProps<T>) {
  // Announced to screen readers after a submit that did not pass (the first invalid field gets focus).
  const [announcement, setAnnouncement] = useState('')
  const announce = (errors: FieldErrors<T>) => {
    const names = Object.keys(errors).filter((name) => name !== 'root')
    const fieldNames = names.map((name) => FIELD_LABELS[name as keyof typeof FIELD_LABELS] ?? name)
    setAnnouncement(fieldNames.length ? `Check ${fieldNames.length === 1 ? 'this field' : 'these fields'}: ${fieldNames.join(', ')}.` : '')
  }
  const form = useTypedForm<T, T>({
    defaultValues: defaultValues as DefaultValues<T>,
    resolver: standardSchemaResolver(schema) as Resolver<T, object, T>,
  })

  return (
    <SuperForm
      form={form}
      onError={announce}
      onSubmit={async (values) => {
        setAnnouncement('')
        if (!(await onSubmit(values, form))) announce(form.formState.errors)
      }}
    >
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <StepLayout
        title={title}
        description={description}
        focusOnMount={focusOnMount}
        footer={<StepFooter edit={edit} isFirst={isFirst} submitLabel={submitLabel} labels={labels} onBack={onBack} onSkip={onSkip} />}
      >
        {children(form)}
      </StepLayout>
    </SuperForm>
  )
}
