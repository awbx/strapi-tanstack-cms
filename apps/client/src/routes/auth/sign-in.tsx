import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { CircleCheck } from 'lucide-react'
import { parseAsStringLiteral, useQueryState } from 'nuqs'

import { AuthFooter, AuthHeader, authLinkClass, OrDivider } from '@/components/auth/auth-page'
import { MagicLinkForm, OAuthButtons, PasswordSignInForm, PhoneOtpForm } from '@/components/auth/sign-in-forms'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DEFAULT_SIGNED_IN_PATH, enabledSignInMethods, type SignInMethod } from '@/lib/auth/features'
import { useAfterSignIn } from '@/lib/auth/use-after-sign-in'
import { signInPageSearchSchema } from '@/lib/session/next-url'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'


const methods = enabledSignInMethods()

export const Route = createFileRoute('/auth/sign-in')({
  validateSearch: signInPageSearchSchema,
  beforeLoad: ({ search, context: { session } }) => {
    // Already signed in: straight on.
    if (session) throw redirect({ href: search.nextUrl ?? DEFAULT_SIGNED_IN_PATH })
  },
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('auth.signInPage.title') }] }),
  component: SignInPage,
})

function SignInPage() {
  const { nextUrl, confirmed } = Route.useSearch()
  const onSignedIn = useAfterSignIn(nextUrl)
  // The method tab lives in the URL (?method=phone), only enabled ones parse.
  const [method, setMethod] = useQueryState('method', parseAsStringLiteral(methods).withDefault(methods[0] ?? 'password'))
  const t = useT()

  return (
    <div className="space-y-8">
      <AuthHeader
        eyebrow={t('auth.signInPage.eyebrow')}
        title={t('auth.signInPage.title')}
        description={methods.length > 1 ? t('auth.signInPage.choose') : t('auth.signInPage.again')}
      />

      {/* Where the email confirmation link lands (users-permissions' email_confirmation_redirection). */}
      {confirmed === '1' && (
        <Alert role="status" className="border-primary/25 bg-accent text-accent-foreground [&>svg]:text-primary">
          <CircleCheck className="size-4" />
          <AlertDescription>{t('auth.signInPage.confirmed')}</AlertDescription>
        </Alert>
      )}

      {methods.length > 1 ? (
        <Tabs value={method} onValueChange={(value) => void setMethod(value as SignInMethod)}>
          <TabsList aria-label={t('auth.method')} className="h-11 w-full rounded-lg">
            {methods.map((m) => (
              <TabsTrigger key={m} value={m} className="h-full flex-1 rounded-md">
                {t(`auth.methods.${m}`)}
              </TabsTrigger>
            ))}
          </TabsList>
          {methods.map((m) => (
            <TabsContent key={m} value={m} className="mt-0 pt-6">
              <MethodForm method={m} nextUrl={nextUrl} onSignedIn={onSignedIn} />
            </TabsContent>
          ))}
        </Tabs>
      ) : methods[0] ? (
        <MethodForm method={methods[0]} nextUrl={nextUrl} onSignedIn={onSignedIn} />
      ) : null}

      {AUTH_FEATURES.oauth.length > 0 && (
        <div className="space-y-4">
          {methods.length > 0 && <OrDivider label={t('auth.signInPage.orContinue')} />}
          <OAuthButtons providers={AUTH_FEATURES.oauth} callbackURL={nextUrl} />
        </div>
      )}

      {AUTH_FEATURES.password && (
        <AuthFooter>
          {t('auth.signInPage.newHere')}{' '}
          <Link to="/auth/sign-up" search={{ nextUrl }} className={authLinkClass}>
            {t('auth.signInPage.create')}
          </Link>
        </AuthFooter>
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
