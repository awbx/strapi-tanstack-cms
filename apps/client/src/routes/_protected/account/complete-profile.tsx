import { createFileRoute, useRouter } from '@tanstack/react-router'
import { ArrowRight, CloudCheck } from 'lucide-react'
import { toast } from 'sonner'

import { CompleteProfile } from '@/components/profile/complete-profile'
import { StepperProgress } from '@/components/stepper/stepper-progress'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth/client'
import { DEFAULT_SIGNED_IN_PATH } from '@/lib/auth/features'
import { skipProfileForSession } from '@/lib/auth/profile'
import { nextUrlSchema, signInSearchSchema } from '@/lib/session/next-url'

/*
 * Where a signed-in user with an incomplete profile is sent (by the
 * `_protected` guard and after sign-in, lib/auth/profile.ts), with where they
 * were going as `nextUrl`. Finishing or "Skip for now" goes there.
 */
export const Route = createFileRoute('/_protected/account/complete-profile')({
  validateSearch: signInSearchSchema,
  head: () => ({ meta: [{ title: 'Complete your profile' }, { name: 'robots', content: 'noindex' }] }),
  component: CompleteProfilePage,
})

function CompleteProfilePage() {
  const { user: guardUser } = Route.useRouteContext()
  const { data: session } = authClient.useSession()
  const user = session?.user ?? guardUser
  const { nextUrl } = Route.useSearch()
  const router = useRouter()
  const target = nextUrlSchema.parse(nextUrl) ?? DEFAULT_SIGNED_IN_PATH
  const firstVisit = !user.firstName

  return (
    <div className="relative isolate">
      <div aria-hidden className="bg-primary/10 absolute -top-24 right-0 -z-10 size-[26rem] rounded-full blur-3xl" />
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <header className="flex flex-col gap-6 border-b pb-8 sm:flex-row sm:items-end sm:justify-between sm:pb-10">
          <div className="space-y-3">
            <p className="text-primary flex items-center gap-2 text-xs font-semibold tracking-[0.18em] uppercase">
              <span aria-hidden className="bg-primary h-px w-6" />
              {firstVisit ? 'Welcome to Acme' : 'Almost done'}
            </p>
            <h1 className="text-4xl font-semibold sm:text-5xl">Complete your profile</h1>
            <p className="text-muted-foreground max-w-prose text-pretty">
              Four short steps so Acme knows who you are and what to show you. Each step is saved as you go.
            </p>
          </div>
          <Button
            variant="outline"
            className="self-start sm:self-auto"
            onClick={async () => {
              skipProfileForSession(user.id)
              await router.navigate({ href: target, replace: true })
            }}
          >
            Skip for now
            <ArrowRight aria-hidden />
          </Button>
        </header>

        <div className="grid gap-6 pt-8 sm:pt-10 lg:grid-cols-[17rem_1fr] lg:gap-12">
          <CompleteProfile
            user={user}
            onComplete={async () => {
              await router.navigate({ href: target, replace: true })
              toast.success('Your profile is complete', { description: 'Thanks! You can change it any time from your account.' })
            }}
            renderProgress={({ entries, handle }) => (
              <aside className="lg:sticky lg:top-24 lg:self-start">
                <div className="bg-secondary text-secondary-foreground relative isolate hidden overflow-hidden rounded-2xl p-6 lg:block">
                  <div className="bg-primary absolute -top-14 -right-14 -z-10 size-32 rounded-full" />
                  <div className="border-primary/40 absolute -top-24 -right-24 -z-10 size-52 rounded-full border" />
                  <p className="mb-6 text-xs font-semibold tracking-[0.2em] uppercase">Your profile</p>
                  <StepperProgress label="Profile steps" entries={entries} handle={handle} orientation="vertical" tone="inverted" />
                  <p className="text-secondary-foreground/70 mt-8 flex items-start gap-2 text-sm text-pretty">
                    <CloudCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
                    Saved after every step. Come back any time to finish.
                  </p>
                </div>
                <StepperProgress label="Profile steps" entries={entries} handle={handle} className="lg:hidden" />
              </aside>
            )}
          />
        </div>
      </div>
    </div>
  )
}
