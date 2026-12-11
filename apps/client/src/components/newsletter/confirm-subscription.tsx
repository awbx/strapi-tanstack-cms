/**
 * The confirm page's body: a button, so that opening the link of the
 * confirmation email (a mail scanner, a preview) subscribes nobody; the click
 * posts the token (POST /api/newsletter/confirm), then the page goes to the
 * confirmed page, or to the error page with the reason.
 */
import { MailCheck } from 'lucide-react'
import { useHydrated } from '@tanstack/react-router'
import { useState } from 'react'

import { HomeButton, NewsletterStatus } from '@/components/newsletter/newsletter-status'
import { Button } from '@/components/ui/button'
import { $api } from '@/lib/api'
import { linkErrorReason, type LinkError } from '@/lib/newsletter/links'
import { useT } from '@/lib/i18n/use-t'

export type Confirm = (token: string) => Promise<unknown>

function useConfirm(): Confirm {
  const mutation = $api.useMutation('post', '/newsletter/confirm')
  return (token) => mutation.mutateAsync({ body: { token } })
}

interface Props {
  token?: string
  onDone: () => void
  onFailed: (reason: LinkError) => void
  confirm?: Confirm
}

export function ConfirmSubscription(props: Props) {
  const confirm = useConfirm()
  return <ConfirmView {...props} confirm={props.confirm ?? confirm} />
}

function ConfirmView({ token, onDone, onFailed, confirm }: Props & { confirm: Confirm }) {
  const t = useT()
  const hydrated = useHydrated()
  const [busy, setBusy] = useState(false)

  async function submit() {
    if (!token) return
    setBusy(true)
    try {
      await confirm(token)
      onDone()
    } catch (failure) {
      // openapi-fetch throws Strapi's error body; a 400 is the link's fault.
      const status = (failure as { error?: { status?: number } } | null)?.error?.status ?? 0
      onFailed(linkErrorReason(status, failure))
      setBusy(false)
    }
  }

  return (
    <NewsletterStatus
      icon={<MailCheck />}
      title={t('newsletter.confirm.title')}
      action={
        token ? (
          <Button size="lg" onClick={() => void submit()} disabled={busy || !hydrated} aria-busy={busy}>
            {busy ? t('newsletter.confirm.working') : t('newsletter.confirm.button')}
          </Button>
        ) : (
          <HomeButton label={t('newsletter.home')} />
        )
      }
    >
      <p className="text-lg text-muted-foreground">{token ? t('newsletter.confirm.text') : t('newsletter.unsubscribe.missing')}</p>
    </NewsletterStatus>
  )
}
