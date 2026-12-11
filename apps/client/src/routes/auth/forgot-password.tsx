import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'

import { AuthFooter, AuthHeader, authLinkClass } from '@/components/auth/auth-page'
import { ForgotPasswordForm } from '@/components/auth/password-forms'
import { requireFeature } from '@/lib/auth/features'
import { signInSearchSchema } from '@/lib/session/next-url'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'

export const Route = createFileRoute('/auth/forgot-password')({
  validateSearch: signInSearchSchema,
  beforeLoad: () => requireFeature(AUTH_FEATURES.password),
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('auth.forgotPage.meta') }] }),
  component: ForgotPasswordPage,
})

function ForgotPasswordPage() {
  const { nextUrl } = Route.useSearch()
  const t = useT()
  return (
    <div className="space-y-8">
      <AuthHeader
        eyebrow={t('auth.forgotPage.eyebrow')}
        title={t('auth.forgotPage.title')}
        description={t('auth.forgotPage.description')}
      />
      <ForgotPasswordForm />
      <AuthFooter>
        <Link to="/auth/sign-in" search={{ nextUrl }} className={`${authLinkClass} inline-flex items-center gap-1.5`}>
          <ArrowLeft aria-hidden className="size-4" />
          {t('auth.backToSignIn')}
        </Link>
      </AuthFooter>
    </div>
  )
}
