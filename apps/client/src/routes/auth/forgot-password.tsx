import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Link } from '@tanstack/react-router'

import { ForgotPasswordForm } from '@/components/auth/password-forms'
import { requireFeature } from '@/lib/auth/features'
import { signInSearchSchema } from '@/lib/session/next-url'

export const Route = createFileRoute('/auth/forgot-password')({
  validateSearch: signInSearchSchema,
  beforeLoad: () => requireFeature(AUTH_FEATURES.password),
  head: () => ({ meta: [{ title: 'Forgot your password' }] }),
  component: ForgotPasswordPage,
})

function ForgotPasswordPage() {
  const { nextUrl } = Route.useSearch()
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Forgot your password?</h1>
      <p className="text-muted-foreground text-sm">Enter your email and we will send you a link to choose a new one.</p>
      <ForgotPasswordForm />
      <Link to="/auth/sign-in" search={{ nextUrl }} className="text-muted-foreground text-sm underline-offset-4 hover:underline">
        Back to sign in
      </Link>
    </div>
  )
}
