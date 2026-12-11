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
import { Pencil } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import type { DefaultValues, FieldErrors, FieldValues, Resolver, UseFormReturn } from 'react-hook-form'
import { z } from 'zod'

import { setAuthError } from '@/components/auth/form-errors'
import { SuperForm } from '@/components/forms/super-form'
import { useTypedForm } from '@/components/forms/use-typed-form'
import { StepFooter, stepFooterLabels, type StepFooterLabels } from '@/components/stepper/step-footer'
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

import { AboutFields, fieldLabels, PreferencesFields, profileFormValues, profileSummary, WorkFields } from './profile-fields'
import { useSchemaResolver } from '@/components/forms/resolver'
import { useT } from '@/lib/i18n/use-t'
import type { Translator } from '@/lib/i18n/translate'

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

const stepLabel = (t: Translator, id: ProfileStepId) => t(`profile.steps.${id}`)

/**
 * The sidebar: the current step is active; steps the saved profile answers
 * are done; the rest open once the required steps before them are saved.
 */
export function profileEntries(user: SessionUser, current: ProfileStepId, t: Translator): SidebarEntry<ProfileStepId>[] {
  const saved = savedSteps(user)
  const reachable = PROFILE_STEP_IDS.indexOf(reachableProfileStep(user))
  return PROFILE_STEP_IDS.map((id, index) => ({
    id,
    label: stepLabel(t, id),
    state: id === current ? 'active' : index > reachable ? 'locked' : id !== 'review' && saved[id] ? 'done' : 'todo',
  }))
}

const footerLabels = (t: Translator): StepFooterLabels => ({ ...stepFooterLabels(t), skip: t('profile.skipStep'), loading: t('common.saving') })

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
  const t = useT()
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
      setAuthError(form, error, t)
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
          title={stepLabel(t, 'about')}
          description={t('profile.stepText.about')}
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
          title={stepLabel(t, 'work')}
          description={t('profile.stepText.work')}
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
          title={stepLabel(t, 'preferences')}
          description={t('profile.stepText.preferences')}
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
          title={stepLabel(t, 'review')}
          description={t('profile.stepText.review')}
          schema={z.object({}) as unknown as z.ZodType<Record<string, never>, Record<string, never>>}
          defaultValues={{}}
          submitLabel={t('profile.finish')}
          labels={{ ...footerLabels(t), loading: t('profile.finishing') }}
          onSubmit={(_, form) => submit({ step: 'review' }, form)}
        >
          {() => (
            <dl className="divide-y rounded-xl border md:col-span-2">
              {(['about', 'work', 'preferences'] as const).map((id) => (
                <div key={id} className="flex items-start gap-4 px-4 py-4 sm:px-5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <dt className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{stepLabel(t, id)}</dt>
                    {profileSummary[id](values, t).map((line, index) => (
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
                    aria-label={t('profile.editStep', { step: stepLabel(t, id).toLowerCase() })}
                    onClick={() => void goTo(id, { edit: true })}
                  >
                    <Pencil aria-hidden />
                    {t('profile.edit')}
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
      {renderProgress({ entries: profileEntries(user, step, t), handle })}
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
  labels,
  focusOnMount,
  onBack,
  onSkip,
  onSubmit,
  children,
}: ProfileStepFormProps<T>) {
  // Announced to screen readers after a submit that did not pass (the first invalid field gets focus).
  const [announcement, setAnnouncement] = useState('')
  const t = useT()
  const announce = (errors: FieldErrors<T>) => {
    const names = Object.keys(errors).filter((name) => name !== 'root')
    const labelsByName: Record<string, string> = fieldLabels(t)
    const fieldNames = names.map((name) => labelsByName[name] ?? name)
    setAnnouncement(fieldNames.length ? t('forms.checkFields', { count: fieldNames.length, fields: fieldNames.join(', ') }) : '')
  }
  const form = useTypedForm<T, T>({
    defaultValues: defaultValues as DefaultValues<T>,
    resolver: useSchemaResolver(schema) as Resolver<T, object, T>,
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
        footer={<StepFooter edit={edit} isFirst={isFirst} submitLabel={submitLabel} labels={labels ?? footerLabels(t)} onBack={onBack} onSkip={onSkip} />}
      >
        {children(form)}
      </StepLayout>
    </SuperForm>
  )
}
