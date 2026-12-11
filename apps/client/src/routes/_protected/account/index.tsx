import { AUTH_FEATURES, WORKFLOW_EXAMPLE_FEATURES } from '@cms/shared' // workflow-example: drop WORKFLOW_EXAMPLE_FEATURES
import { useMutation } from '@tanstack/react-query'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { LogOut, ShieldCheck, ShieldMinus } from 'lucide-react'
import { z } from 'zod'

import { accountQueries, IdentitiesSection, SessionsSection, SettingsCard } from '@/components/auth/account-sections'
import { Can } from '@/components/auth/can'
import { RequestsAccountCard } from '@/features/workflow-example/components/links' // workflow-example
import { ChangePasswordForm } from '@/components/auth/password-forms'
import { YourDataSection } from '@/components/auth/your-data-section'
import { CompleteProfileCard, ProfileDetailsSection } from '@/components/profile/profile-section'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth/client'
import { useReloadSession } from '@/lib/auth/use-after-sign-in'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'
import type { MessageKey } from '@/lib/i18n/translate'

export const Route = createFileRoute('/_protected/account/')({
  // `?confirm=delete`: back from signing in again to delete the account (lib/auth/account-data.ts).
  validateSearch: z.object({ confirm: z.enum(['delete']).optional().catch(undefined) }),
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('account.meta') }, { name: 'robots', content: 'noindex' }] }),
  // Rendered on the server with the page; a failure shows in its section.
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(accountQueries.identities()).catch(() => null),
      queryClient.ensureQueryData(accountQueries.sessions()).catch(() => null),
    ]),
  component: AccountPage,
})

const SECTIONS = (
  [
    { id: 'profile', label: 'account.profile', shown: true },
    { id: 'profile-details', label: 'account.sectionDetails', shown: true },
    { id: 'requests', label: 'account.sectionRequests', shown: WORKFLOW_EXAMPLE_FEATURES.enabled }, // workflow-example
    { id: 'sign-in-methods', label: 'account.methods', shown: true },
    { id: 'password', label: 'account.password', shown: AUTH_FEATURES.password },
    { id: 'devices', label: 'account.devices', shown: true },
    { id: 'your-data', label: 'account.sectionData', shown: true },
    { id: 'sign-out', label: 'account.signOut', shown: true },
  ] satisfies Array<{ id: string; label: MessageKey; shown: boolean }>
).filter((section) => section.shown)

function AccountPage() {
  const { user } = Route.useRouteContext()
  const { confirm } = Route.useSearch()
  const { data: session } = authClient.useSession()
  const router = useRouter()
  const reloadSession = useReloadSession()
  const signOut = useMutation({
    mutationFn: () => authClient.signOut(),
    onSuccess: async () => {
      // Home first: reloading /account signed out would redirect to sign-in.
      await router.navigate({ to: '/' })
      await reloadSession()
    },
  })
  const current = session?.user ?? user
  const phoneNumber = session?.user.phoneNumber
  const fullName = [current.firstName, current.lastName].filter(Boolean).join(' ')
  const t = useT()

  return (
    <div className="relative isolate">
      <div aria-hidden className="bg-primary/10 absolute -top-24 right-0 -z-10 size-[26rem] rounded-full blur-3xl" />
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <header className="space-y-3 border-b pb-8 sm:pb-10">
          <p className="text-primary flex items-center gap-2 text-xs font-semibold tracking-[0.18em] uppercase">
            <span aria-hidden className="bg-primary h-px w-6" />
            {t('account.settings')}
          </p>
          <h1 className="text-4xl font-semibold sm:text-5xl">{t('account.title')}</h1>
          <p className="text-muted-foreground max-w-prose text-pretty">
            {t('account.intro', { username: current.username })}
          </p>
        </header>

        <div className="grid gap-10 pt-8 sm:pt-10 lg:grid-cols-[13rem_1fr] lg:gap-16">
          <nav aria-label={t('account.sections')} className="hidden lg:block">
            <ul className="sticky top-24 -mx-3 space-y-1 text-sm">
              {SECTIONS.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-ring block rounded-md px-3 py-2 transition-colors focus-visible:ring-2 focus-visible:outline-none"
                  >
                    {t(section.label)}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="min-w-0 space-y-6">
            <CompleteProfileCard user={current} />

            <SettingsCard id="profile" title={t('account.profile')} description={t('account.profileText')}>
              <div className="flex items-center gap-4 sm:gap-5">
                <span
                  aria-hidden
                  className="bg-secondary text-secondary-foreground font-display flex size-14 shrink-0 items-center justify-center rounded-full text-2xl font-medium uppercase sm:size-16"
                >
                  {(current.firstName || current.username).charAt(0)}
                </span>
                <dl className="grid min-w-0 flex-1 gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
                  {fullName && <ProfileField label={t('account.name')} value={fullName} />}
                  <ProfileField label={t('account.username')} value={current.username} />
                  <ProfileField label={t('account.email')} value={current.email} />
                  {phoneNumber && <ProfileField label={t('account.phone')} value={phoneNumber} />}
                </dl>
              </div>

              {AUTH_FEATURES.accessControl && (
                <div className="bg-muted/60 flex flex-col gap-3 rounded-xl p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3 text-sm">
                    <span className="text-muted-foreground">{t('account.role')}</span>
                    <Badge variant="secondary" className="hover:bg-secondary" data-testid="account-role">
                      {session?.user.role?.name ?? '…'}
                    </Badge>
                  </div>
                  {/* UI only: Strapi's `can` policy decides (@cms/shared/auth-access). */}
                  <Can
                    resource="leadSubmission"
                    action="review"
                    fallback={
                      <p className="text-muted-foreground flex items-center gap-2 text-sm">
                        <ShieldMinus aria-hidden className="size-4 shrink-0" />
                        {t('account.cannotReview')}
                      </p>
                    }
                  >
                    <p className="flex items-center gap-2 text-sm">
                      <ShieldCheck aria-hidden className="text-primary size-4 shrink-0" />
                      {t('account.canReview')}
                    </p>
                  </Can>
                </div>
              )}
            </SettingsCard>

            <ProfileDetailsSection user={current} />
            <RequestsAccountCard />

            <IdentitiesSection />

            {AUTH_FEATURES.password && (
              <SettingsCard
                id="password"
                title={t('account.password')}
                description={t('account.passwordText')}
              >
                <div className="max-w-md">
                  <ChangePasswordForm />
                </div>
              </SettingsCard>
            )}

            <SessionsSection />

            <YourDataSection user={current} confirmDelete={confirm === 'delete'} />

            <SettingsCard
              id="sign-out"
              title={t('account.signOut')}
              description={t('account.signOutText')}
              tone="destructive"
            >
              <Button
                variant="outline"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive border-destructive/40 w-full sm:w-auto"
                disabled={signOut.isPending}
                onClick={() => signOut.mutate()}
              >
                <LogOut aria-hidden />
                {t('account.signOut')}
              </Button>
            </SettingsCard>
          </div>
        </div>
      </div>
    </div>
  )
}

function ProfileField({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{label}</dt>
      <dd className="truncate font-medium">{value}</dd>
    </div>
  )
}
