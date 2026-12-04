import { useMutation } from '@tanstack/react-query'
import { createFileRoute, useRouter } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import { signOut } from '@/lib/session/session'

export const Route = createFileRoute('/_protected/account')({
  head: () => ({ meta: [{ title: 'Account' }, { name: 'robots', content: 'noindex' }] }),
  component: AccountPage,
})

function AccountPage() {
  const { user } = Route.useRouteContext()
  const router = useRouter()
  const signOutMutation = useMutation({
    mutationFn: () => signOut(),
    onSuccess: async () => {
      await router.invalidate()
    },
  })

  return (
    <section className="container mx-auto max-w-md px-4 py-16">
      <h1 className="text-2xl font-semibold">Account</h1>
      <p className="text-muted-foreground mt-2">Signed in as {user.email}</p>
      <Button className="mt-6" variant="outline" disabled={signOutMutation.isPending} onClick={() => signOutMutation.mutate()}>
        Sign out
      </Button>
    </section>
  )
}
