import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'

import { AuthFooter, AuthHeader, authLinkClass, OrDivider } from '@/components/auth/auth-page'
import { SignUpForm } from '@/components/auth/password-forms'
import { OAuthButtons } from '@/components/auth/sign-in-forms'
import { DEFAULT_SIGNED_IN_PATH, requireFeature } from '@/lib/auth/features'
import { useAfterSignIn } from '@/lib/auth/use-after-sign-in'
import { signInSearchSchema } from '@/lib/session/next-url'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'

/* Password sign-up. Magic link, phone and OAuth sign users up on first sign-in. */
export const Route = createFileRoute('/auth/sign-up')({
  validateSearch: signInSearchSchema,
  beforeLoad: ({ search, context: { session } }) => {
    requireFeature(AUTH_FEATURES.password)
    // Already signed in: straight on, like sign-in.
    if (session) throw redirect({ href: search.nextUrl ?? DEFAULT_SIGNED_IN_PATH })
  },
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('auth.signUpPage.meta') }] }),
  component: SignUpPage,
})

function SignUpPage() {
  const { nextUrl } = Route.useSearch()
  const onSignedIn = useAfterSignIn(nextUrl)
  const t = useT()
  return (
    <div className="space-y-8">
      <AuthHeader
        eyebrow={t('auth.signUpPage.eyebrow')}
        title={t('auth.signUpPage.title')}
        description={t('auth.signUpPage.description')}
      />
      <SignUpForm onSignedIn={onSignedIn} />
      {AUTH_FEATURES.oauth.length > 0 && (
        <div className="space-y-4">
          <OrDivider label={t('auth.signUpPage.orSignUp')} />
          <OAuthButtons providers={AUTH_FEATURES.oauth} callbackURL={nextUrl} />
        </div>
      )}
      <AuthFooter>
        {t('auth.signUpPage.haveAccount')}{' '}
        <Link to="/auth/sign-in" search={{ nextUrl }} className={authLinkClass}>
          {t('auth.signIn')}
        </Link>
      </AuthFooter>
    </div>
  )
}
