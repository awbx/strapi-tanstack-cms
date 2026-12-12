/** A confirm or unsubscribe link that did not work: `?reason=invalid|expired|error`. */
import { NEWSLETTER_FEATURES } from '@cms/shared'
import { createFileRoute } from '@tanstack/react-router'
import { CircleAlert } from 'lucide-react'

import { HomeButton, NewsletterStatus, NOINDEX } from '@/components/newsletter/newsletter-status'
import { parseLinkError } from '@/lib/newsletter/links'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'
import { requireFeature } from '@/lib/auth/features'

export const Route = createFileRoute('/{-$locale}/newsletter/error')({
  // Not found while the newsletter is off (FEATURES.newsletter, CMS_FEATURES_NEWSLETTER).
  beforeLoad: () => requireFeature(NEWSLETTER_FEATURES.enabled),
  validateSearch: (search: Record<string, unknown>) => ({ reason: parseLinkError(search.reason) }),
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('newsletter.failed.title') }, ...NOINDEX] }),
  component: LinkError,
})

function LinkError() {
  const { reason } = Route.useSearch()
  const t = useT()
  const text = reason === 'expired' ? t('newsletter.failed.expired') : reason === 'error' ? t('newsletter.error') : t('newsletter.failed.invalid')
  return (
    <NewsletterStatus icon={<CircleAlert />} tone="error" title={t('newsletter.failed.title')} action={<HomeButton label={t('newsletter.home')} />}>
      <p className="text-lg text-muted-foreground">{text}</p>
    </NewsletterStatus>
  )
}
