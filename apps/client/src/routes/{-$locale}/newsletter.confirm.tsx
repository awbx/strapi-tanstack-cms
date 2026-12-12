/**
 * The confirmation email's link: `/newsletter/confirm?token=`. Opening it
 * changes nothing (mail scanners and previews follow links); the visitor
 * confirms with the button (POST /api/newsletter/confirm), then lands on the
 * confirmed page, or on the error page with the reason. The HTML is the same
 * for everyone with this URL, the action happens in the browser.
 */
import { NEWSLETTER_FEATURES } from '@cms/shared'
import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { ConfirmSubscription } from '@/components/newsletter/confirm-subscription'
import { NOINDEX } from '@/components/newsletter/newsletter-status'
import { translatorOf } from '@/lib/i18n/translate'
import { requireFeature } from '@/lib/auth/features'

export const Route = createFileRoute('/{-$locale}/newsletter/confirm')({
  // Not found while the newsletter is off (FEATURES.newsletter, CMS_FEATURES_NEWSLETTER).
  beforeLoad: () => requireFeature(NEWSLETTER_FEATURES.enabled),
  validateSearch: (search: Record<string, unknown>) => ({
    token: typeof search.token === 'string' ? search.token : undefined,
  }),
  head: ({ match }) => ({
    meta: [{ title: translatorOf(match.context)('newsletter.confirm.title') }, ...NOINDEX, { name: 'referrer', content: 'no-referrer' }],
  }),
  component: ConfirmPage,
})

function ConfirmPage() {
  const { token } = Route.useSearch()
  const params = Route.useParams()
  const navigate = useNavigate()
  return (
    <ConfirmSubscription
      token={token}
      onDone={() => void navigate({ to: '/{-$locale}/newsletter/confirmed', params, replace: true })}
      onFailed={(reason) => void navigate({ to: '/{-$locale}/newsletter/error', params, search: { reason }, replace: true })}
    />
  )
}
