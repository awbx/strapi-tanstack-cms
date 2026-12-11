/**
 * The unsubscribe page's body: a button, so that opening the link (a mail
 * scanner, a preview) changes nothing; the click posts the token
 * (POST /api/newsletter/unsubscribe). Mail clients' own one-click button
 * (RFC 8058) posts straight to the endpoint and never sees this page.
 */
import { MailMinus } from 'lucide-react'
import { useHydrated } from '@tanstack/react-router'
import { useState } from 'react'

import { HomeButton, NewsletterStatus } from '@/components/newsletter/newsletter-status'
import { Button } from '@/components/ui/button'
import { $api } from '@/lib/api'
import { linkErrorReason } from '@/lib/newsletter/links'
import { useT } from '@/lib/i18n/use-t'

export type Unsubscribe = (token: string) => Promise<unknown>

function useUnsubscribe(): Unsubscribe {
  const mutation = $api.useMutation('post', '/newsletter/unsubscribe')
  return (token) => mutation.mutateAsync({ body: { token } })
}

export function UnsubscribeConfirm(props: { token?: string; onDone: () => void; unsubscribe?: Unsubscribe }) {
  const unsubscribe = useUnsubscribe()
  return <UnsubscribeView {...props} unsubscribe={props.unsubscribe ?? unsubscribe} />
}

function UnsubscribeView({ token, onDone, unsubscribe }: { token?: string; onDone: () => void; unsubscribe: Unsubscribe }) {
  const t = useT()
  const hydrated = useHydrated()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function confirm() {
    if (!token) return
    setBusy(true)
    setError(undefined)
    try {
      await unsubscribe(token)
      onDone()
    } catch (failure) {
      // openapi-fetch throws Strapi's error body; a 400 is the link's fault.
      const status = (failure as { error?: { status?: number } } | null)?.error?.status ?? 0
      const reason = linkErrorReason(status, failure)
      setError(reason === 'error' ? t('newsletter.error') : reason === 'expired' ? t('newsletter.failed.expired') : t('newsletter.failed.invalid'))
      setBusy(false)
    }
  }

  return (
    <NewsletterStatus
      icon={<MailMinus />}
      title={t('newsletter.unsubscribe.title')}
      action={
        token ? (
          <Button size="lg" onClick={() => void confirm()} disabled={busy || !hydrated} aria-busy={busy}>
            {busy ? t('newsletter.unsubscribe.working') : t('newsletter.unsubscribe.button')}
          </Button>
        ) : (
          <HomeButton label={t('newsletter.home')} />
        )
      }
    >
      <p className="text-lg text-muted-foreground">{token ? t('newsletter.unsubscribe.text') : t('newsletter.unsubscribe.missing')}</p>
      {error && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      )}
    </NewsletterStatus>
  )
}
