import type { StrapiAuthError } from '@cms/strapi-client/auth'
import { Link } from '@tanstack/react-router'
import { LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { authErrorMessage } from '@/lib/auth/errors'

/**
 * Runs a single-use exchange (magic-link token, OAuth grant) once on mount:
 * the token is spent on the first call, so a second effect run (StrictMode)
 * must not call it again.
 */
export function useExchangeOnce(exchange: () => Promise<StrapiAuthError | null>) {
  const started = useRef(false)
  const [error, setError] = useState<StrapiAuthError | null>(null)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void exchange().then(setError)
  }, [exchange])
  return error
}

export function ExchangeStatus({ error, pendingText }: { error: StrapiAuthError | string | null; pendingText: string }) {
  if (!error) {
    return (
      <p role="status" className="text-muted-foreground flex items-center gap-2 text-sm">
        <LoaderCircle className="size-4 animate-spin" /> {pendingText}
      </p>
    )
  }
  return (
    <div role="alert" className="space-y-3 text-sm">
      <p className="text-destructive">{typeof error === 'string' ? error : authErrorMessage(error)}</p>
      <Link to="/auth/sign-in" className="underline-offset-4 hover:underline">
        Back to sign in
      </Link>
    </div>
  )
}
