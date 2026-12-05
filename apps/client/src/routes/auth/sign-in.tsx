import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { parseAsStringLiteral, useQueryState } from 'nuqs'

import { MagicLinkForm, OAuthButtons, PasswordSignInForm, PhoneOtpForm } from '@/components/auth/sign-in-forms'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DEFAULT_SIGNED_IN_PATH, enabledSignInMethods, type SignInMethod } from '@/lib/auth/features'
import { useAfterSignIn } from '@/lib/auth/use-after-sign-in'
import { signInPageSearchSchema } from '@/lib/session/next-url'
import { getUserSession } from '@/lib/session/session'

const METHOD_LABELS: Record<SignInMethod, string> = {
  password: 'Password',
  'magic-link': 'Email link',
  phone: 'Phone',
}

const methods = enabledSignInMethods()

export const Route = createFileRoute('/auth/sign-in')({
  validateSearch: signInPageSearchSchema,
  beforeLoad: async ({ search }) => {
    // Already signed in: straight on.
    if (await getUserSession()) throw redirect({ href: search.nextUrl ?? DEFAULT_SIGNED_IN_PATH })
  },
  head: () => ({ meta: [{ title: 'Sign in' }] }),
  component: SignInPage,
})

function SignInPage() {
  const { nextUrl, confirmed } = Route.useSearch()
  const onSignedIn = useAfterSignIn(nextUrl)
  // The method tab lives in the URL (?method=phone), only enabled ones parse.
  const [method, setMethod] = useQueryState('method', parseAsStringLiteral(methods).withDefault(methods[0] ?? 'password'))

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Sign in</h1>

      {/* Where the email confirmation link lands (users-permissions' email_confirmation_redirection). */}
      {confirmed === '1' && (
        <Alert role="status">
          <AlertDescription>Your email is confirmed. Sign in to continue.</AlertDescription>
        </Alert>
      )}

      {methods.length > 1 ? (
        <Tabs value={method} onValueChange={(value) => void setMethod(value as SignInMethod)}>
          <TabsList className="w-full">
            {methods.map((m) => (
              <TabsTrigger key={m} value={m} className="flex-1">
                {METHOD_LABELS[m]}
              </TabsTrigger>
            ))}
          </TabsList>
          {methods.map((m) => (
            <TabsContent key={m} value={m} className="pt-4">
              <MethodForm method={m} nextUrl={nextUrl} onSignedIn={onSignedIn} />
            </TabsContent>
          ))}
        </Tabs>
      ) : methods[0] ? (
        <MethodForm method={methods[0]} nextUrl={nextUrl} onSignedIn={onSignedIn} />
      ) : null}

      {AUTH_FEATURES.oauth.length > 0 && (
        <>
          {methods.length > 0 && <p className="text-muted-foreground text-center text-sm">or</p>}
          <OAuthButtons providers={AUTH_FEATURES.oauth} callbackURL={nextUrl} />
        </>
      )}

      {AUTH_FEATURES.password && (
        <p className="text-muted-foreground text-center text-sm">
          No account yet?{' '}
          <Link to="/auth/sign-up" search={{ nextUrl }} className="text-foreground underline-offset-4 hover:underline">
            Sign up
          </Link>
        </p>
      )}
    </div>
  )
}

function MethodForm({ method, nextUrl, onSignedIn }: { method: SignInMethod; nextUrl?: string; onSignedIn: () => Promise<void> }) {
  switch (method) {
    case 'password':
      return <PasswordSignInForm nextUrl={nextUrl} onSignedIn={onSignedIn} />
    case 'magic-link':
      return <MagicLinkForm callbackURL={nextUrl} />
    case 'phone':
      return <PhoneOtpForm onSignedIn={onSignedIn} />
  }
}
