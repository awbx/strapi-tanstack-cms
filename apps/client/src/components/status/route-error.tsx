import { AUTH_FEATURES } from '@cms/shared'
import { isStrapiError } from '@cms/strapi-client'
import { type ErrorComponentProps, Link, useLocation, useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'

import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { authClient } from '@/lib/auth/client'
import { reportError } from '@/lib/error-tracking'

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

/*
 * The router's default error boundary: what went wrong in words, by status.
 * Reports unexpected errors from an effect, so once per error, in the
 * browser: an error thrown while rendering on the server is dehydrated and
 * reaches this boundary again after hydration.
 */
export function RouteError({ error, reset }: ErrorComponentProps) {
  const status = errorStatus(error)
  useEffect(() => {
    if (!isExpected(status)) reportError(error, { mechanism: 'error-boundary' })
  }, [error, status])

  if (status === 401) return <SignInRequired />
  if (status === 403) return AUTH_FEATURES.enabled ? <ForbiddenWithSession /> : <Forbidden signedIn={false} />
  if (status === 404) {
    return (
      <ErrorPage title="Page not found" description="This page does not exist or is no longer available.">
        <HomeButton />
      </ErrorPage>
    )
  }
  return <UnexpectedError error={error} reset={reset} />
}

function ErrorPage({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <Empty className="min-h-[50vh]" role="alert">
      <EmptyHeader>
        <EmptyTitle className="text-2xl">{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row justify-center gap-2">{children}</EmptyContent>
    </Empty>
  )
}

function HomeButton({ variant = 'outline' }: { variant?: 'default' | 'outline' }) {
  return (
    <Button asChild variant={variant}>
      <Link to="/">Go to the home page</Link>
    </Button>
  )
}

function SignInButton() {
  const { href } = useLocation()
  return (
    <Button asChild>
      <Link to="/auth/sign-in" search={{ nextUrl: href }}>
        Sign in
      </Link>
    </Button>
  )
}

function SignInRequired() {
  return (
    <ErrorPage title="Sign in to continue" description="This page is only available to signed-in users.">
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
  return (
    <ErrorPage
      title="You don't have access to this page"
      description={
        signedIn
          ? 'Your account does not have permission to view it. If you think it should, ask an administrator.'
          : AUTH_FEATURES.enabled
            ? 'You may need to sign in with an account that has access.'
            : 'This content is not public.'
      }
    >
      {!signedIn && AUTH_FEATURES.enabled && <SignInButton />}
      <HomeButton variant={signedIn ? 'default' : 'outline'} />
    </ErrorPage>
  )
}

function UnexpectedError({ error, reset }: Pick<ErrorComponentProps, 'error' | 'reset'>) {
  const router = useRouter()
  const message = isStrapiError(error) ? error.error.message : error instanceof Error ? error.message : String(error)
  return (
    <ErrorPage title="Something went wrong" description="The page could not be loaded. Try again in a moment.">
      <Button
        onClick={() => {
          reset()
          void router.invalidate()
        }}
      >
        Try again
      </Button>
      <HomeButton />
      {import.meta.env.DEV && (
        <pre className="mt-4 w-full max-w-xl overflow-auto rounded-md bg-muted p-3 text-left text-xs">{message}</pre>
      )}
    </ErrorPage>
  )
}
