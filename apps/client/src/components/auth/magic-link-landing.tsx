import type { StrapiAuthError } from '@cms/strapi-client/auth'
import { useRef, useState } from 'react'

import { AuthHeader } from '@/components/auth/auth-page'
import { ExchangeStatus } from '@/components/auth/exchange-status'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth/client'
import { LINK_EMAIL_CALLBACK } from '@/lib/auth/features'
import { useAfterSignIn } from '@/lib/auth/use-after-sign-in'
import { useT } from '@/lib/i18n/use-t'

/*
 * The page a magic link opens (`?token=…&callbackURL=…`, built by Strapi from
 * `magicLink.url`). Nothing happens until the visitor clicks: a link someone
 * else crafted and got opened in this browser (with their own token) must
 * neither sign it in to their account (login CSRF) nor add their address to
 * the signed-in account. Strapi refuses a token used for anything but what it
 * was asked for (sign-in, or adding an address to this same account); the
 * click keeps the visitor in the loop. `email` (link tokens) is shown in the
 * question; Strapi checks the token, not this text.
 */
export function MagicLinkLanding({ token, callbackURL, email }: { token?: string; callbackURL?: string; email?: string }) {
  const linking = callbackURL === LINK_EMAIL_CALLBACK
  const afterSignIn = useAfterSignIn(callbackURL)
  const t = useT()
  const started = useRef(false)
  const [state, setState] = useState<'confirm' | 'pending' | StrapiAuthError>('confirm')

  async function exchange() {
    // Single use: a double click must not spend the token twice.
    if (!token || started.current) return
    started.current = true
    setState('pending')
    const { error } = linking ? await authClient.magicLink.link({ token }) : await authClient.magicLink.verify({ token })
    if (error) return setState(error)
    await afterSignIn()
  }

  const title = linking
    ? email
      ? t('auth.magicLink.confirmAdd', { email })
      : t('auth.magicLink.confirmAddUnknown')
    : t('auth.magicLink.signingIn')
  const description = linking ? t('auth.magicLink.confirmAddText') : t('auth.magicLink.confirmSignInText')

  return (
    <div className="space-y-8">
      <AuthHeader eyebrow={t('auth.magicLink.eyebrow')} title={title} description={token && state === 'confirm' ? description : undefined} />
      {!token ? (
        <ExchangeStatus error={t('auth.magicLink.incomplete')} pendingText="" />
      ) : state === 'confirm' ? (
        <Button size="lg" className="w-full" onClick={() => void exchange()}>
          {linking ? t('auth.magicLink.add') : t('auth.signIn')}
        </Button>
      ) : (
        <ExchangeStatus
          error={state === 'pending' ? null : state}
          pendingText={linking ? t('auth.magicLink.addingPending') : t('auth.magicLink.pending')}
        />
      )}
    </div>
  )
}
