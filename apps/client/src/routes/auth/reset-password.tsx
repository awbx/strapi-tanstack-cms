import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Link } from '@tanstack/react-router'
import { CircleAlert } from 'lucide-react'
import { z } from 'zod'

import { AuthHeader, authLinkClass } from '@/components/auth/auth-page'
import { ResetPasswordForm } from '@/components/auth/password-forms'
import { requireFeature } from '@/lib/auth/features'
import { useAfterSignIn } from '@/lib/auth/use-after-sign-in'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'
import { useScrubUrlParams } from '@/lib/security/scrub-url'

/*
 * Target of users-permissions' reset email (`?code=`): auth-extras sets the
 * "Reset password page" (advanced setting `email_reset_password`) to
 * `${CLIENT_URL}/auth/reset-password` at boot.
 */
export const Route = createFileRoute('/auth/reset-password')({
  validateSearch: z.object({ code: z.string().min(1).max(500).optional().catch(undefined) }),
  beforeLoad: () => requireFeature(AUTH_FEATURES.password),
  // The code is in the URL: never in a Referer (lib/security/scrub-url.ts takes it out of the address bar).
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('auth.resetPage.title') }, { name: 'referrer', content: 'no-referrer' }] }),
  component: ResetPasswordPage,
})

function ResetPasswordPage() {
  const { code } = Route.useSearch()
  useScrubUrlParams(['code'])
  const onSignedIn = useAfterSignIn(undefined)
  const t = useT()
  return (
    <div className="space-y-8">
      <AuthHeader
        eyebrow={t('auth.forgotPage.eyebrow')}
        title={t('auth.resetPage.title')}
        description={code ? t('auth.resetPage.description') : undefined}
      />
      {code ? (
        <ResetPasswordForm code={code} onSignedIn={onSignedIn} />
      ) : (
        <div className="border-destructive/30 bg-destructive/5 flex gap-3 rounded-xl border p-5 text-sm">
          <CircleAlert aria-hidden className="text-destructive mt-0.5 size-4 shrink-0" />
          <p>
            {t('auth.resetPage.incomplete')}{' '}
            <Link to="/auth/forgot-password" className={authLinkClass}>
              {t('auth.resetPage.askNew')}
            </Link>
            .
          </p>
        </div>
      )}
    </div>
  )
}
