import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { useCallback } from 'react'
import { z } from 'zod'

import { AuthHeader } from '@/components/auth/auth-page'
import { ExchangeStatus, useExchangeOnce } from '@/components/auth/exchange-status'
import { providerName } from '@/components/auth/sign-in-forms'
import { authClient } from '@/lib/auth/client'
import { useAfterSignIn } from '@/lib/auth/use-after-sign-in'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'

/*
 * Where the OAuth relay ends (Strapi's `grant.callback`,
 * `${CLIENT_URL}/auth/callback/<provider>`). The provider's answer waits in
 * Strapi's grant session, which the relay keeps in the site's cookies; a
 * server function exchanges it for a session (or links the provider when
 * signed in). `error` is set on failure (by Strapi or the relay).
 */
export const Route = createFileRoute('/auth/callback/$provider')({
  validateSearch: z.object({
    error: z.string().max(200).optional().catch(undefined),
    error_description: z.string().max(500).optional().catch(undefined),
  }),
  beforeLoad: ({ params }) => {
    if (!AUTH_FEATURES.oauth.includes(params.provider as (typeof AUTH_FEATURES.oauth)[number])) throw notFound()
  },
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('auth.magicLink.signingIn') }, { name: 'referrer', content: 'no-referrer' }] }),
  component: OAuthCallbackPage,
})

function OAuthCallbackPage() {
  const { provider } = Route.useParams()
  const { error: providerError } = Route.useSearch()
  const afterSignIn = useAfterSignIn(undefined)
  const t = useT()
  const name = providerName(provider)

  const exchange = useCallback(async () => {
    if (providerError) return null
    const { data, error } = await authClient.signIn.socialCallback({ provider })
    if (error) return error
    // Where signIn.social asked to go (kept in a cookie across the redirects).
    await afterSignIn(data.callbackURL)
    return null
  }, [provider, providerError, afterSignIn])
  const error = useExchangeOnce(exchange)

  return (
    <div className="space-y-8">
      <AuthHeader
        eyebrow={t('auth.oauth.eyebrow')}
        title={t('auth.oauth.title', { provider: name })}
        description={providerError || error ? undefined : t('auth.oauth.text', { provider: name })}
      />
      <ExchangeStatus
        error={providerError ? t('auth.oauth.failed', { provider: name }) : error}
        pendingText={t('auth.oauth.pending')}
      />
    </div>
  )
}

