import type { StrapiAuthError } from '@cms/strapi-client/auth'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, CircleAlert, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { authErrorMessage } from '@/lib/auth/errors'
import { useT } from '@/lib/i18n/use-t'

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
  const t = useT()
  if (!error) {
    return (
      <p role="status" className="bg-muted text-muted-foreground flex items-center gap-3 rounded-xl p-5 text-sm">
        <LoaderCircle aria-hidden className="text-primary size-5 motion-safe:animate-spin" /> {pendingText}
      </p>
    )
  }
  return (
    <div role="alert" className="border-destructive/30 bg-destructive/5 flex gap-3 rounded-xl border p-5 text-sm">
      <CircleAlert aria-hidden className="text-destructive mt-0.5 size-4 shrink-0" />
      <div className="space-y-3">
        <p className="text-destructive font-medium">{typeof error === 'string' ? error : authErrorMessage(error, t)}</p>
        <Button asChild size="sm" variant="outline">
          <Link to="/auth/sign-in">
            <ArrowLeft aria-hidden />
            {t('auth.backToSignIn')}
          </Link>
        </Button>
      </div>
    </div>
  )
}
