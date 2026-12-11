import type { SessionUser } from '@cms/strapi-client/auth'
import {
  profileAboutSchema,
  profilePreferencesSchema,
  profileWorkSchema,
  type ProfileAbout,
  type ProfilePreferences,
  type ProfileWork,
} from '@cms/strapi-schemas/auth'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Check, UserRoundPen } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import type { DefaultValues, FieldValues, Resolver, UseFormReturn } from 'react-hook-form'
import { toast } from 'sonner'
import type { z } from 'zod'

import { SettingsCard } from '@/components/auth/account-sections'
import { setAuthError } from '@/components/auth/form-errors'
import { SubmitButton } from '@/components/forms/fields/submit'
import { SuperForm } from '@/components/forms/super-form'
import { useTypedForm } from '@/components/forms/use-typed-form'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Progress } from '@/components/ui/progress'
import { authClient } from '@/lib/auth/client'
import { COMPLETE_PROFILE_PATH, isProfileComplete, profileProgress } from '@/lib/auth/profile'
import { cn } from '@/lib/utils'

import { AboutFields, PreferencesFields, profileFormValues, profileSummary, WorkFields } from './profile-fields'
import { useSchemaResolver } from '@/components/forms/resolver'
import { useT } from '@/lib/i18n/use-t'

/** On the account page while the profile is incomplete: how far along, and the way back into the flow. */
export function CompleteProfileCard({ user }: { user: SessionUser }) {
  const t = useT()
  if (isProfileComplete(user)) return null
  const progress = profileProgress(user)
  const labelId = 'complete-profile-progress'
  return (
    <section
      aria-labelledby="complete-profile-title"
      data-testid="complete-profile-card"
      className="bg-accent/50 border-primary/25 relative isolate overflow-hidden rounded-2xl border p-5 sm:p-8"
    >
      <div aria-hidden className="border-primary/20 absolute -top-16 -right-16 -z-10 size-48 rounded-full border" />
      <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 gap-4">
          <span aria-hidden className="bg-primary text-primary-foreground flex size-11 shrink-0 items-center justify-center rounded-full">
            <UserRoundPen className="size-5" />
          </span>
          <div className="min-w-0 space-y-1">
            <h2 id="complete-profile-title" className="text-2xl font-semibold">
              {t('profile.card.title')}
            </h2>
            <p className="text-muted-foreground text-sm text-pretty">{t('profile.card.text')}</p>
          </div>
        </div>
        <Link
          to={COMPLETE_PROFILE_PATH}
          search={{ nextUrl: '/account' }}
          className="bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:ring-ring inline-flex h-10 shrink-0 items-center justify-center gap-2 self-start rounded-md px-5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none sm:self-auto"
        >
          {progress.done === 0 ? t('profile.card.start') : t('profile.card.continue')}
          <ArrowRight aria-hidden className="size-4" />
        </Link>
      </div>
      <div className="mt-6 space-y-3">
        <div className="flex items-center justify-between text-sm">
          <span id={labelId} className="font-medium">
            {t('profile.card.progress')}
          </span>
          <span className="text-muted-foreground tabular-nums">{t('profile.card.parts', { done: progress.done, count: progress.total })}</span>
        </div>
        <Progress value={progress.percent} aria-labelledby={labelId} aria-valuetext={t.number(progress.percent / 100, { style: 'percent' })} className="bg-primary/15 h-2" />
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {progress.parts.map((part) => (
            <li key={part.id} className={cn('flex items-center gap-1.5', part.done ? 'text-foreground' : 'text-muted-foreground')}>
              <span
                aria-hidden
                className={cn(
                  'flex size-4 items-center justify-center rounded-full border',
                  part.done ? 'bg-primary border-primary text-primary-foreground' : 'border-muted-foreground/40',
                )}
              >
                {part.done && <Check className="size-3" strokeWidth={3} />}
              </span>
              {t(`profile.steps.${part.id}`)}
              <span className="sr-only">{part.done ? t('profile.card.done') : t('profile.card.todo')}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/** Saves one group of profile fields, then puts the new user in the session. */
function ProfileGroupForm<T extends FieldValues>({
  schema,
  defaultValues,
  children,
}: {
  schema: z.ZodType<T, T>
  defaultValues: T
  children: (form: UseFormReturn<T, object, T>) => ReactNode
}) {
  const queryClient = useQueryClient()
  const t = useT()
  const form = useTypedForm<T, T>({
    defaultValues: defaultValues as DefaultValues<T>,
    resolver: useSchemaResolver(schema) as Resolver<T, object, T>,
  })
  return (
    <SuperForm
      form={form}
      formProps={{ className: 'space-y-5' }}
      onSubmit={async (values) => {
        const { data, error } = await authClient.updateProfile(values)
        if (error) return setAuthError(form, error, t)
        queryClient.setQueryData(authClient.sessionQueryKey, { user: data.user })
        form.reset(values)
        toast.success(t('profile.saved'))
      }}
    >
      <div className="grid gap-5 md:grid-cols-2">{children(form)}</div>
      <SubmitButton label={t('profile.save')} loadingText={t('common.saving')} className="w-full sm:w-auto" />
    </SuperForm>
  )
}

/** The account page's profile editor: the flow's step forms, one panel each. */
export function ProfileDetailsSection({ user }: { user: SessionUser }) {
  const values = profileFormValues(user)
  const [open, setOpen] = useState<string>('')
  const t = useT()
  const groups = [
    {
      id: 'about',
      label: t('profile.steps.about'),
      summary: profileSummary.about(values, t).join(' · '),
      form: (
        <ProfileGroupForm<ProfileAbout> schema={profileAboutSchema} defaultValues={{ firstName: values.firstName, lastName: values.lastName, username: values.username }}>
          {(form) => <AboutFields form={form} />}
        </ProfileGroupForm>
      ),
    },
    {
      id: 'work',
      label: t('profile.steps.work'),
      summary: profileSummary.work(values, t).join(' · '),
      form: (
        <ProfileGroupForm<ProfileWork> schema={profileWorkSchema} defaultValues={{ jobTitle: values.jobTitle, company: values.company, teamSize: values.teamSize }}>
          {(form) => <WorkFields form={form} />}
        </ProfileGroupForm>
      ),
    },
    {
      id: 'preferences',
      label: t('profile.steps.preferences'),
      summary: user.language ? profileSummary.preferences(values, t).join(' · ') : t('profile.summary.notSet'),
      form: (
        <ProfileGroupForm<ProfilePreferences>
          schema={profilePreferencesSchema}
          defaultValues={{ language: values.language, newsletter: values.newsletter, interests: values.interests }}
        >
          {(form) => <PreferencesFields form={form} />}
        </ProfileGroupForm>
      ),
    },
  ]

  return (
    <SettingsCard id="profile-details" title={t('profile.details')} description={t('profile.detailsText')}>
      <Accordion type="single" collapsible value={open} onValueChange={setOpen} className="rounded-xl border">
        {groups.map((group) => (
          <AccordionItem key={group.id} value={group.id} className="px-4 last:border-b-0 sm:px-5">
            <AccordionTrigger className="gap-4 py-4 hover:no-underline">
              <span className="min-w-0 text-start">
                <span className="block font-sans font-medium">{group.label}</span>
                <span className="text-muted-foreground block truncate font-sans text-sm font-normal">{group.summary}</span>
              </span>
            </AccordionTrigger>
            {/* Mounted when opened, so each panel starts from the saved values. */}
            <AccordionContent className="pt-1 pb-5">{open === group.id && group.form}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </SettingsCard>
  )
}
