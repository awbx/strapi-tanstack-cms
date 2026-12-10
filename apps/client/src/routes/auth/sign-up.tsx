import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'

import { AuthFooter, AuthHeader, authLinkClass, OrDivider } from '@/components/auth/auth-page'
import { SignUpForm } from '@/components/auth/password-forms'
import { OAuthButtons } from '@/components/auth/sign-in-forms'
import { DEFAULT_SIGNED_IN_PATH, requireFeature } from '@/lib/auth/features'
import { useAfterSignIn } from '@/lib/auth/use-after-sign-in'
import { signInSearchSchema } from '@/lib/session/next-url'

/* Password sign-up. Magic link, phone and OAuth sign users up on first sign-in. */
export const Route = createFileRoute('/auth/sign-up')({
  validateSearch: signInSearchSchema,
  beforeLoad: ({ search, context: { session } }) => {
    requireFeature(AUTH_FEATURES.password)
    // Already signed in: straight on, like sign-in.
    if (session) throw redirect({ href: search.nextUrl ?? DEFAULT_SIGNED_IN_PATH })
  },
  head: () => ({ meta: [{ title: 'Sign up' }] }),
  component: SignUpPage,
})

function SignUpPage() {
  const { nextUrl } = Route.useSearch()
  const onSignedIn = useAfterSignIn(nextUrl)
  return (
    <div className="space-y-8">
      <AuthHeader
        eyebrow="Join Acme"
        title="Create an account"
        description="It takes a minute. Pick a username, add your email and choose a password."
      />
      <SignUpForm onSignedIn={onSignedIn} />
      {AUTH_FEATURES.oauth.length > 0 && (
        <div className="space-y-4">
          <OrDivider label="or sign up with" />
          <OAuthButtons providers={AUTH_FEATURES.oauth} callbackURL={nextUrl} />
        </div>
      )}
      <AuthFooter>
        Already have an account?{' '}
        <Link to="/auth/sign-in" search={{ nextUrl }} className={authLinkClass}>
          Sign in
        </Link>
      </AuthFooter>
    </div>
  )
}
