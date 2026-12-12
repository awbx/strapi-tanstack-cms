/** After the unsubscribe button. The same page for everyone. */
import { NEWSLETTER_FEATURES } from '@cms/shared'
import { createFileRoute } from '@tanstack/react-router'
import { MailX } from 'lucide-react'

import { HomeButton, NewsletterStatus, NOINDEX } from '@/components/newsletter/newsletter-status'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'
import { requireFeature } from '@/lib/auth/features'

export const Route = createFileRoute('/{-$locale}/newsletter/unsubscribed')({
  // Not found while the newsletter is off (FEATURES.newsletter, CMS_FEATURES_NEWSLETTER).
  beforeLoad: () => requireFeature(NEWSLETTER_FEATURES.enabled),
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('newsletter.unsubscribed.title') }, ...NOINDEX] }),
  component: Unsubscribed,
})

function Unsubscribed() {
  const t = useT()
  return (
    <NewsletterStatus icon={<MailX />} title={t('newsletter.unsubscribed.title')} action={<HomeButton label={t('newsletter.home')} />}>
      <p className="text-lg text-muted-foreground">{t('newsletter.unsubscribed.text')}</p>
    </NewsletterStatus>
  )
}
