import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Link } from '@tanstack/react-router'
import { z } from 'zod'

import { ResetPasswordForm } from '@/components/auth/password-forms'
import { requireFeature } from '@/lib/auth/features'
import { useAfterSignIn } from '@/lib/auth/use-after-sign-in'

/*
 * Target of users-permissions' reset email (`?code=`): auth-extras sets the
 * "Reset password page" (advanced setting `email_reset_password`) to
 * `${CLIENT_URL}/auth/reset-password` at boot.
 */
export const Route = createFileRoute('/auth/reset-password')({
  validateSearch: z.object({ code: z.string().min(1).max(500).optional().catch(undefined) }),
  beforeLoad: () => requireFeature(AUTH_FEATURES.password),
  head: () => ({ meta: [{ title: 'Choose a new password' }] }),
  component: ResetPasswordPage,
})

function ResetPasswordPage() {
  const { code } = Route.useSearch()
  const onSignedIn = useAfterSignIn(undefined)
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Choose a new password</h1>
      {code ? (
        <ResetPasswordForm code={code} onSignedIn={onSignedIn} />
      ) : (
        <p className="text-sm">
          This link is incomplete.{' '}
          <Link to="/auth/forgot-password" className="underline-offset-4 hover:underline">
            Ask for a new one
          </Link>
          .
        </p>
      )}
    </div>
  )
}
