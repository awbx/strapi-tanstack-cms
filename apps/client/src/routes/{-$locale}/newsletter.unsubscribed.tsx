/** After the unsubscribe button. The same page for everyone. */
import { createFileRoute } from '@tanstack/react-router'
import { MailX } from 'lucide-react'

import { HomeButton, NewsletterStatus, NOINDEX } from '@/components/newsletter/newsletter-status'
import { useLocale } from '@/lib/i18n/queries'
import { newsletterCopy } from '@/lib/newsletter/copy'

export const Route = createFileRoute('/{-$locale}/newsletter/unsubscribed')({
  head: ({ match }) => ({ meta: [{ title: newsletterCopy(match.context.locale).unsubscribed.title }, ...NOINDEX] }),
  component: Unsubscribed,
})

function Unsubscribed() {
  const copy = newsletterCopy(useLocale().locale)
  return (
    <NewsletterStatus icon={<MailX />} title={copy.unsubscribed.title} action={<HomeButton label={copy.home} />}>
      <p className="text-lg text-muted-foreground">{copy.unsubscribed.text}</p>
    </NewsletterStatus>
  )
}
