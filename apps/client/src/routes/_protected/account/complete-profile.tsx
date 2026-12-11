import type { SessionUser } from '@cms/strapi-client/auth'
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { ArrowRight, CloudCheck } from 'lucide-react'
import { useCallback, useState } from 'react'
import { toast } from 'sonner'

import { CompleteProfile } from '@/components/profile/complete-profile'
import { StepperProgress } from '@/components/stepper/stepper-progress'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth/client'
import { DEFAULT_SIGNED_IN_PATH } from '@/lib/auth/features'
import { completeProfileSearchSchema, resolveProfileStep, type ProfileStepId } from '@/lib/auth/profile'
import { PROFILE_SKIP_QUERY_KEY } from '@/lib/auth/profile-skip'
import { profileStateFn, saveProfileStepFn, skipProfileFn } from '@/lib/auth/server-fns'
import { nextUrlSchema } from '@/lib/session/next-url'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'

/*
 * Where a signed-in user with an incomplete profile is sent (by the
 * `_protected` guard and after sign-in, lib/auth/profile.ts), with where they
 * were going as `nextUrl`. Server-rendered: the loader fetches the saved
 * profile from Strapi with the session (`profileStateFn`) and the step comes
 * from `?step=` (without it, the first step the profile has not answered; a
 * step not reachable yet falls back to it). Finishing or "Skip for now"
 * (server functions) goes to `nextUrl`.
 */
export const Route = createFileRoute('/_protected/account/complete-profile')({
  validateSearch: completeProfileSearchSchema,
  // A step change loads the saved profile again (a save has just changed it).
  loaderDeps: ({ search: { step, edit } }) => ({ step, edit }),
  loader: async ({ deps: { step }, location, context: { queryClient } }) => {
    const state = await profileStateFn()
    if (!state.user) throw redirect({ to: '/auth/sign-in', search: { nextUrl: location.href } })
    // What the session shows (navbar, guards) is the user Strapi has now.
    queryClient.setQueryData(authClient.sessionQueryKey, { user: state.user })
    const current = resolveProfileStep(state.user, step)
    if (step && step !== current) {
      throw redirect({ to: '/account/complete-profile', search: (prev) => ({ ...prev, step: current, edit: undefined }), replace: true })
    }
    return { user: state.user, language: state.language, step: current }
  },
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('profile.page.title') }, { name: 'robots', content: 'noindex' }] }),
  component: CompleteProfilePage,
})

function CompleteProfilePage() {
  const { user, language, step } = Route.useLoaderData()
  const { nextUrl, edit } = Route.useSearch()
  const router = useRouter()
  const navigate = Route.useNavigate()
  const queryClient = useQueryClient()
  const saveStep = useServerFn(saveProfileStepFn)
  const skipProfile = useServerFn(skipProfileFn)
  const [skipping, setSkipping] = useState(false)
  const target = nextUrlSchema.parse(nextUrl) ?? DEFAULT_SIGNED_IN_PATH
  const firstVisit = !user.firstName
  const t = useT()

  const goTo = useCallback(
    (to: ProfileStepId, options?: { edit?: boolean }) =>
      navigate({ search: (prev) => ({ ...prev, step: to, edit: options?.edit || undefined }) }),
    [navigate],
  )

  const onSaved = useCallback(
    (saved: SessionUser) => {
      queryClient.setQueryData(authClient.sessionQueryKey, { user: saved })
    },
    [queryClient],
  )

  return (
    <div className="relative isolate">
      <div aria-hidden className="bg-primary/10 absolute -top-24 right-0 -z-10 size-[26rem] rounded-full blur-3xl" />
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <header className="flex flex-col gap-6 border-b pb-8 sm:flex-row sm:items-end sm:justify-between sm:pb-10">
          <div className="space-y-3">
            <p className="text-primary flex items-center gap-2 text-xs font-semibold tracking-[0.18em] uppercase">
              <span aria-hidden className="bg-primary h-px w-6" />
              {firstVisit ? t('profile.page.welcome') : t('profile.page.almostDone')}
            </p>
            <h1 className="text-4xl font-semibold sm:text-5xl">{t('profile.page.title')}</h1>
            <p className="text-muted-foreground max-w-prose text-pretty">{t('profile.page.intro')}</p>
          </div>
          <Button
            variant="outline"
            className="self-start sm:self-auto"
            disabled={skipping}
            onClick={async () => {
              setSkipping(true)
              try {
                const { data, error } = await skipProfile({ data: { nextUrl: target } })
                if (error) {
                  toast.error(t('profile.page.skipFailed'), { description: t.message(error.error.message) })
                  return
                }
                // The guard reads it from the cache (the cookie is httpOnly).
                queryClient.setQueryData(PROFILE_SKIP_QUERY_KEY, data.skippedFor)
                await router.navigate({ href: data.href, replace: true })
              } finally {
                setSkipping(false)
              }
            }}
          >
            {t('profile.page.skip')}
            <ArrowRight aria-hidden />
          </Button>
        </header>

        <div className="grid gap-6 pt-8 sm:pt-10 lg:grid-cols-[17rem_1fr] lg:gap-12">
          <CompleteProfile
            user={user}
            language={language}
            step={step}
            edit={edit === true && step !== 'review'}
            goTo={goTo}
            save={(input) => saveStep({ data: input })}
            onSaved={onSaved}
            onComplete={async () => {
              await router.navigate({ href: target, replace: true })
              toast.success(t('profile.page.complete'), { description: t('profile.page.completeText') })
            }}
            renderProgress={({ entries, handle }) => (
              <aside className="lg:sticky lg:top-24 lg:self-start">
                <div className="bg-secondary text-secondary-foreground relative isolate hidden overflow-hidden rounded-2xl p-6 lg:block">
                  <div className="bg-primary absolute -top-14 -right-14 -z-10 size-32 rounded-full" />
                  <div className="border-primary/40 absolute -top-24 -right-24 -z-10 size-52 rounded-full border" />
                  <p className="mb-6 text-xs font-semibold tracking-[0.2em] uppercase">{t('profile.page.yours')}</p>
                  <StepperProgress label={t('profile.page.steps')} entries={entries} handle={handle} orientation="vertical" tone="inverted" />
                  <p className="text-secondary-foreground/70 mt-8 flex items-start gap-2 text-sm text-pretty">
                    <CloudCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
                    {t('profile.page.savedNote')}
                  </p>
                </div>
                <StepperProgress label={t('profile.page.steps')} entries={entries} handle={handle} className="lg:hidden" />
              </aside>
            )}
          />
        </div>
      </div>
    </div>
  )
}
