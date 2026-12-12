/** Where a confirmed subscription lands (`/newsletter/confirm` redirects here). The same page for everyone. */
import { NEWSLETTER_FEATURES } from '@cms/shared'
import { createFileRoute } from '@tanstack/react-router'
import { MailCheck } from 'lucide-react'

import { HomeButton, NewsletterStatus, NOINDEX } from '@/components/newsletter/newsletter-status'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'
import { requireFeature } from '@/lib/auth/features'

export const Route = createFileRoute('/{-$locale}/newsletter/confirmed')({
  // Not found while the newsletter is off (FEATURES.newsletter, CMS_FEATURES_NEWSLETTER).
  beforeLoad: () => requireFeature(NEWSLETTER_FEATURES.enabled),
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('newsletter.confirmed.title') }, ...NOINDEX] }),
  component: Confirmed,
})

function Confirmed() {
  const t = useT()
  return (
    <NewsletterStatus icon={<MailCheck />} title={t('newsletter.confirmed.title')} action={<HomeButton label={t('newsletter.home')} />}>
      <p className="text-lg text-muted-foreground">{t('newsletter.confirmed.text')}</p>
    </NewsletterStatus>
  )
}
