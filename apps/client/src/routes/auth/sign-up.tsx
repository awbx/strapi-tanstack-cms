import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Link } from '@tanstack/react-router'

import { SignUpForm } from '@/components/auth/password-forms'
import { OAuthButtons } from '@/components/auth/sign-in-forms'
import { requireFeature } from '@/lib/auth/features'
import { useAfterSignIn } from '@/lib/auth/use-after-sign-in'
import { signInSearchSchema } from '@/lib/session/next-url'

/* Password sign-up. Magic link, phone and OAuth sign users up on first sign-in. */
export const Route = createFileRoute('/auth/sign-up')({
  validateSearch: signInSearchSchema,
  beforeLoad: () => requireFeature(AUTH_FEATURES.password),
  head: () => ({ meta: [{ title: 'Sign up' }] }),
  component: SignUpPage,
})

function SignUpPage() {
  const { nextUrl } = Route.useSearch()
  const onSignedIn = useAfterSignIn(nextUrl)
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Create an account</h1>
      <SignUpForm onSignedIn={onSignedIn} />
      <OAuthButtons providers={AUTH_FEATURES.oauth} callbackURL={nextUrl} />
      <p className="text-muted-foreground text-center text-sm">
        Already have an account?{' '}
        <Link to="/auth/sign-in" search={{ nextUrl }} className="text-foreground underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  )
}
