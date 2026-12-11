import { AUTH_FEATURES, isOidcProvider } from '@cms/shared'
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, notFound, useRouter } from '@tanstack/react-router'
import { useCallback } from 'react'
import { z } from 'zod'

import { AuthHeader, authLinkClass } from '@/components/auth/auth-page'
import { ExchangeStatus, useExchangeOnce } from '@/components/auth/exchange-status'
import { providerName } from '@/components/auth/sign-in-forms'
import { authClient } from '@/lib/auth/client'
import { OAUTH_ERRORS } from '@/lib/auth/oauth-errors'
import { useAfterSignIn, useReloadSession } from '@/lib/auth/use-after-sign-in'
import { nextUrlSchema } from '@/lib/session/next-url'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'

/*
 * Where an OAuth round trip ends.
 *
 * - OpenID Connect providers (microsoft, google, oidc): the relay has
 *   already finished it (lib/auth/oauth-relay.server.ts) and says how:
 *   `status=signed-in` (session cookies set: on to `nextUrl`, or the
 *   complete-profile page first for a new account), `status=linked` (back to
 *   the account page), or `error=<OAUTH_ERRORS>`.
 * - Grant providers: Strapi's grant `callback`; the provider's answer waits
 *   in Strapi's grant session, which a server function exchanges for a
 *   session (or a link when signed in).
 */
export const Route = createFileRoute('/auth/callback/$provider')({
  validateSearch: z.object({
    error: z.string().max(200).optional().catch(undefined),
    error_description: z.string().max(500).optional().catch(undefined),
    status: z.enum(['signed-in', 'linked']).optional().catch(undefined),
    nextUrl: nextUrlSchema,
  }),
  beforeLoad: ({ params }) => {
    if (!AUTH_FEATURES.oauth.includes(params.provider as (typeof AUTH_FEATURES.oauth)[number])) throw notFound()
  },
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('auth.magicLink.signingIn') }, { name: 'referrer', content: 'no-referrer' }] }),
  component: OAuthCallbackPage,
})

function OAuthCallbackPage() {
  const { provider } = Route.useParams()
  const { error: providerError, status, nextUrl } = Route.useSearch()
  const { session } = Route.useRouteContext()
  const afterSignIn = useAfterSignIn(undefined)
  const reloadSession = useReloadSession()
  const router = useRouter()
  const queryClient = useQueryClient()
  const t = useT()
  const name = providerName(provider)
  const oidc = isOidcProvider(provider)

  const exchange = useCallback(async () => {
    if (providerError) return null
    if (oidc) {
      if (status === 'signed-in') {
        await afterSignIn(nextUrl)
      } else if (status === 'linked') {
        await queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[1] === '/auth/identities' })
        await reloadSession()
        await router.navigate({ href: nextUrl ?? '/account', replace: true })
      }
      return null
    }
    const { data, error } = await authClient.signIn.socialCallback({ provider })
    if (error) return error
    // Where signIn.social asked to go (kept in a cookie across the redirects).
    await afterSignIn(data.callbackURL)
    return null
  }, [provider, providerError, oidc, status, nextUrl, afterSignIn, reloadSession, router, queryClient])
  const error = useExchangeOnce(exchange)

  const known = (OAUTH_ERRORS as readonly string[]).includes(providerError ?? '')
  const message = providerError
    ? known
      ? t(`auth.oauth.errors.${providerError as (typeof OAUTH_ERRORS)[number]}`, { provider: name })
      : t('auth.oauth.failed', { provider: name })
    : error

  return (
    <div className="space-y-8">
      <AuthHeader
        eyebrow={t('auth.oauth.eyebrow')}
        title={t('auth.oauth.title', { provider: name })}
        description={message ? undefined : status === 'linked' ? t('auth.oauth.linking', { provider: name }) : t('auth.oauth.text', { provider: name })}
      />
      <ExchangeStatus error={message} pendingText={t('auth.oauth.pending')} />
      {message && (
        <p className="text-sm">
          {session ? (
            <Link to="/account" className={authLinkClass}>
              {t('auth.oauth.backToAccount')}
            </Link>
          ) : (
            <Link to="/auth/sign-in" className={authLinkClass}>
              {t('auth.oauth.backToSignIn')}
            </Link>
          )}
        </p>
      )}
    </div>
  )
}
