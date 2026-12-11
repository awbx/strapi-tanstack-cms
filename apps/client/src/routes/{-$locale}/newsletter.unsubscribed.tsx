/** After the unsubscribe button. The same page for everyone. */
import { createFileRoute } from '@tanstack/react-router'
import { MailX } from 'lucide-react'

import { HomeButton, NewsletterStatus, NOINDEX } from '@/components/newsletter/newsletter-status'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'

export const Route = createFileRoute('/{-$locale}/newsletter/unsubscribed')({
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
