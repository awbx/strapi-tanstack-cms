import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Link } from '@tanstack/react-router'
import { CircleAlert } from 'lucide-react'
import { z } from 'zod'

import { AuthHeader, authLinkClass } from '@/components/auth/auth-page'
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
    <div className="space-y-8">
      <AuthHeader
        eyebrow="Account recovery"
        title="Choose a new password"
        description={code ? 'At least 8 characters. You will be signed in once it is saved.' : undefined}
      />
      {code ? (
        <ResetPasswordForm code={code} onSignedIn={onSignedIn} />
      ) : (
        <div className="border-destructive/30 bg-destructive/5 flex gap-3 rounded-xl border p-5 text-sm">
          <CircleAlert aria-hidden className="text-destructive mt-0.5 size-4 shrink-0" />
          <p>
            This link is incomplete.{' '}
            <Link to="/auth/forgot-password" className={authLinkClass}>
              Ask for a new one
            </Link>
            .
          </p>
        </div>
      )}
    </div>
  )
}
