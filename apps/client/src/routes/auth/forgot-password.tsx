import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'

import { AuthFooter, AuthHeader, authLinkClass } from '@/components/auth/auth-page'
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
    <div className="space-y-8">
      <AuthHeader
        eyebrow="Account recovery"
        title="Forgot your password?"
        description="It happens. Enter your email and we will send you a link to choose a new one."
      />
      <ForgotPasswordForm />
      <AuthFooter>
        <Link to="/auth/sign-in" search={{ nextUrl }} className={`${authLinkClass} inline-flex items-center gap-1.5`}>
          <ArrowLeft aria-hidden className="size-4" />
          Back to sign in
        </Link>
      </AuthFooter>
    </div>
  )
}
