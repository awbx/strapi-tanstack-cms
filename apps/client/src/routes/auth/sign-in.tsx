import { createFileRoute } from '@tanstack/react-router'

import { signInSearchSchema } from '@/lib/session/next-url'

// Placeholder: the sign-in screens come with the auth client.
export const Route = createFileRoute('/auth/sign-in')({
  validateSearch: signInSearchSchema,
  head: () => ({ meta: [{ title: 'Sign in' }, { name: 'robots', content: 'noindex' }] }),
  component: SignInPage,
})

function SignInPage() {
  return (
    <section className="container mx-auto max-w-md px-4 py-16">
      <h1 className="text-2xl font-semibold">Sign in</h1>
      <p className="text-muted-foreground mt-2">Sign-in is not available yet.</p>
    </section>
  )
}
