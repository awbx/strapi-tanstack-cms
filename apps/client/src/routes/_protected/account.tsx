import { AUTH_FEATURES } from '@cms/shared'
import { useMutation } from '@tanstack/react-query'
import { createFileRoute, useRouter } from '@tanstack/react-router'

import { accountQueries, IdentitiesSection, SessionsSection } from '@/components/auth/account-sections'
import { Can } from '@/components/auth/can'
import { ChangePasswordForm } from '@/components/auth/password-forms'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth/client'
import { useReloadSession } from '@/lib/auth/use-after-sign-in'

export const Route = createFileRoute('/_protected/account')({
  head: () => ({ meta: [{ title: 'Account' }, { name: 'robots', content: 'noindex' }] }),
  // Rendered on the server with the page; a failure shows in its section.
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(accountQueries.identities()).catch(() => null),
      queryClient.ensureQueryData(accountQueries.sessions()).catch(() => null),
    ]),
  component: AccountPage,
})

function AccountPage() {
  const { user } = Route.useRouteContext()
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

  return (
    <section className="container mx-auto max-w-xl space-y-6 px-4 py-16">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Account</h1>
        <p className="text-muted-foreground">
          Signed in as {current.username} ({current.email}
          {session?.user.phoneNumber ? `, ${session.user.phoneNumber}` : ''})
        </p>
      </div>

      {AUTH_FEATURES.accessControl && (
        <section className="space-y-2 border-t pt-6">
          <h2 className="text-lg font-semibold">Role</h2>
          <p className="text-sm" data-testid="account-role">
            {session?.user.role?.name ?? '…'}
          </p>
          {/* UI only: Strapi's `can` policy decides (@cms/shared/auth-access). */}
          <Can
            resource="leadSubmission"
            action="review"
            fallback={<p className="text-muted-foreground text-sm">Your role cannot review lead submissions.</p>}
          >
            <p className="text-sm">You can review lead submissions.</p>
          </Can>
        </section>
      )}

      <IdentitiesSection />

      {AUTH_FEATURES.password && (
        <section className="space-y-3 border-t pt-6">
          <h2 className="text-lg font-semibold">Password</h2>
          <ChangePasswordForm />
        </section>
      )}

      <SessionsSection />

      <div className="border-t pt-6">
        <Button variant="outline" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
          Sign out
        </Button>
      </div>
    </section>
  )
}
