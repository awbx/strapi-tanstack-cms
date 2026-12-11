import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute } from '@tanstack/react-router'
import { useCallback } from 'react'
import { z } from 'zod'

import { AuthHeader } from '@/components/auth/auth-page'
import { ExchangeStatus, useExchangeOnce } from '@/components/auth/exchange-status'
import { authClient } from '@/lib/auth/client'
import { LINK_EMAIL_CALLBACK, requireFeature } from '@/lib/auth/features'
import { useAfterSignIn } from '@/lib/auth/use-after-sign-in'
import { nextUrlSchema } from '@/lib/session/next-url'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'

/*
 * The page a magic link opens (`?token=…&callbackURL=…`, built by Strapi from
 * `magicLink.url`). Signs in with the token, or adds the email to the
 * signed-in account when the link was asked for from the account page.
 */
export const Route = createFileRoute('/auth/magic-link')({
  validateSearch: z.object({
    token: z.string().max(200).optional().catch(undefined),
    callbackURL: nextUrlSchema,
  }),
  beforeLoad: () => requireFeature(AUTH_FEATURES.magicLink),
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('auth.magicLink.signingIn') }, { name: 'referrer', content: 'no-referrer' }] }),
  component: MagicLinkPage,
})

function MagicLinkPage() {
  const { token, callbackURL } = Route.useSearch()
  const linking = callbackURL === LINK_EMAIL_CALLBACK
  const afterSignIn = useAfterSignIn(callbackURL)
  const t = useT()

  const exchange = useCallback(async () => {
    if (!token) return null
    const { error } = linking ? await authClient.magicLink.link({ token }) : await authClient.magicLink.verify({ token })
    if (error) return error
    await afterSignIn()
    return null
  }, [token, linking, afterSignIn])
  const error = useExchangeOnce(exchange)

  return (
    <div className="space-y-8">
      <AuthHeader
        eyebrow={t('auth.magicLink.eyebrow')}
        title={linking ? t('auth.magicLink.adding') : t('auth.magicLink.signingIn')}
        description={token && !error ? t('auth.magicLink.checkingText') : undefined}
      />
      <ExchangeStatus
        error={token ? error : t('auth.magicLink.incomplete')}
        pendingText={linking ? t('auth.magicLink.addingPending') : t('auth.magicLink.pending')}
      />
    </div>
  )
}
