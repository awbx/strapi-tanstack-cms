import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { MagicLinkLanding } from '@/components/auth/magic-link-landing'
import { requireFeature } from '@/lib/auth/features'
import { nextUrlSchema } from '@/lib/session/next-url'
import { translatorOf } from '@/lib/i18n/translate'
import { useOneTimeParam } from '@/lib/security/scrub-url'

/*
 * The page a magic link opens (`?token=…&callbackURL=…[&email=…]`, built by
 * Strapi from `magicLink.url`). Signs in with the token, or adds the email to
 * the signed-in account when the link was asked for from the account page,
 * once the visitor confirms (components/auth/magic-link-landing.tsx).
 */
export const Route = createFileRoute('/auth/magic-link')({
  validateSearch: z.object({
    token: z.string().max(200).optional().catch(undefined),
    callbackURL: nextUrlSchema,
    email: z.email().max(254).optional().catch(undefined),
  }),
  beforeLoad: () => requireFeature(AUTH_FEATURES.magicLink),
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('auth.magicLink.signingIn') }, { name: 'referrer', content: 'no-referrer' }] }),
  component: MagicLinkPage,
})

function MagicLinkPage() {
  const search = Route.useSearch()
  const token = useOneTimeParam('token', search.token)
  return <MagicLinkLanding token={token} callbackURL={search.callbackURL} email={search.email} />
}
