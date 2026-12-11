/**
 * The unsubscribe link of every newsletter email: `/newsletter/unsubscribe?token=`.
 * Opening it changes nothing (mail scanners follow links); the visitor
 * confirms with the button, then lands on the unsubscribed page. The HTML is
 * the same for everyone with this URL, the action happens in the browser.
 */
import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { NOINDEX } from '@/components/newsletter/newsletter-status'
import { UnsubscribeConfirm } from '@/components/newsletter/unsubscribe-confirm'
import { translatorOf } from '@/lib/i18n/translate'
import { useScrubUrlParams } from '@/lib/security/scrub-url'

export const Route = createFileRoute('/{-$locale}/newsletter/unsubscribe')({
  validateSearch: (search: Record<string, unknown>) => ({
    token: typeof search.token === 'string' ? search.token : undefined,
  }),
  head: ({ match }) => ({
    meta: [{ title: translatorOf(match.context)('newsletter.unsubscribe.title') }, ...NOINDEX, { name: 'referrer', content: 'no-referrer' }],
  }),
  component: UnsubscribePage,
})

function UnsubscribePage() {
  const { token } = Route.useSearch()
  useScrubUrlParams(['token'])
  const params = Route.useParams()
  const navigate = useNavigate()
  return <UnsubscribeConfirm token={token} onDone={() => void navigate({ to: '/{-$locale}/newsletter/unsubscribed', params, replace: true })} />
}
