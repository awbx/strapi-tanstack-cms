import { AUTH_FEATURES } from '@cms/shared'
import { isStrapiError } from '@cms/strapi-client'
import { type ErrorComponentProps, Link, useLocation, useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'

import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth/client'
import { reportError } from '@/lib/error-tracking'

import { ErrorPage, HomeButton } from './error-page'
import { useT } from '@/lib/i18n/use-t'

/** The HTTP status behind a route error: a Strapi error body (`$api`), or an error carrying `status`. */
export function errorStatus(error: unknown): number | undefined {
  for (const candidate of [error, (error as { cause?: unknown } | null)?.cause]) {
    if (isStrapiError(candidate)) return candidate.error.status
    const status = (candidate as { status?: unknown } | null)?.status
    if (typeof status === 'number') return status
  }
  return undefined
}

/** Expected answers (signed out, not allowed, not found) are pages, not incidents. */
const isExpected = (status: number | undefined) => status === 401 || status === 403 || status === 404

/**
 * A page's code chunk failed to load: the site was redeployed (or, in dev,
 * Vite re-bundled) while this tab was open. A full reload fixes it.
 */
export function isStaleChunkError(error: unknown) {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|tsr-split=/i.test(
    message,
  )
}

/*
 * The router's default error boundary: what went wrong in words, by status.
 * Reports unexpected errors from an effect, so once per error, in the
 * browser: an error thrown while rendering on the server is dehydrated and
 * reaches this boundary again after hydration.
 */
export function RouteError({ error, reset }: ErrorComponentProps) {
  const status = errorStatus(error)
  const stale = isStaleChunkError(error)
  const t = useT()
  useEffect(() => {
    if (!isExpected(status) && !stale) reportError(error, { mechanism: 'error-boundary' })
  }, [error, status, stale])

  if (stale) return <NewVersion />
  if (status === 401) return <SignInRequired />
  if (status === 403) return AUTH_FEATURES.enabled ? <ForbiddenWithSession /> : <Forbidden signedIn={false} />
  if (status === 404) {
    return (
      <ErrorPage code="404" title={t('status.notFound')} description={t('status.notFoundText')}>
        <HomeButton />
      </ErrorPage>
    )
  }
  return <UnexpectedError error={error} reset={reset} />
}



function SignInButton() {
  const { href } = useLocation()
  const t = useT()
  return (
    <Button asChild size="lg">
      <Link to="/auth/sign-in" search={{ nextUrl: href }}>
        {t('status.signIn')}
      </Link>
    </Button>
  )
}

function SignInRequired() {
  const t = useT()
  return (
    <ErrorPage code="401" title={t('status.signInTitle')} description={t('status.signInText')}>
      {AUTH_FEATURES.enabled && <SignInButton />}
      <HomeButton />
    </ErrorPage>
  )
}

/** Only rendered with auth on: the session query exists then. */
function ForbiddenWithSession() {
  const { data: session, isPending } = authClient.useSession()
  if (isPending) return null
  return <Forbidden signedIn={!!session} />
}

function Forbidden({ signedIn }: { signedIn: boolean }) {
  const t = useT()
  return (
    <ErrorPage
      code="403"
      title={t('status.forbiddenTitle')}
      description={signedIn ? t('status.forbiddenSignedIn') : AUTH_FEATURES.enabled ? t('status.forbiddenSignIn') : t('status.forbiddenPrivate')}
    >
      {!signedIn && AUTH_FEATURES.enabled && <SignInButton />}
      <HomeButton variant={signedIn ? 'default' : 'outline'} />
    </ErrorPage>
  )
}

function NewVersion() {
  const t = useT()
  return (
    <ErrorPage code={t('status.newVersionCode')} title={t('status.newVersionTitle')} description={t('status.newVersionText')}>
      <Button size="lg" onClick={() => window.location.reload()}>
        {t('status.reload')}
      </Button>
      <HomeButton />
    </ErrorPage>
  )
}

function UnexpectedError({ error, reset }: Pick<ErrorComponentProps, 'error' | 'reset'>) {
  const router = useRouter()
  const t = useT()
  const message = isStrapiError(error) ? error.error.message : error instanceof Error ? error.message : String(error)
  return (
    <ErrorPage
      code="500"
      title={t('status.errorTitle')}
      description={t('status.errorText')}
      details={
        import.meta.env.DEV && (
          <details className="mt-12 w-full rounded-xl border bg-card text-left">
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-muted-foreground">
              {t('status.errorDetails')}
            </summary>
            <pre className="overflow-x-auto border-t px-4 py-3 text-xs whitespace-pre-wrap break-words">{message}</pre>
          </details>
        )
      }
    >
      <Button
        size="lg"
        onClick={() => {
          reset()
          void router.invalidate()
        }}
      >
        {t('status.tryAgain')}
      </Button>
      <HomeButton />
    </ErrorPage>
  )
}
