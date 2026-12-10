/** Where a confirmed subscription lands (`/newsletter/confirm` redirects here). The same page for everyone. */
import { createFileRoute } from '@tanstack/react-router'
import { MailCheck } from 'lucide-react'

import { HomeButton, NewsletterStatus, NOINDEX } from '@/components/newsletter/newsletter-status'
import { useLocale } from '@/lib/i18n/queries'
import { newsletterCopy } from '@/lib/newsletter/copy'

export const Route = createFileRoute('/{-$locale}/newsletter/confirmed')({
  head: ({ match }) => ({ meta: [{ title: newsletterCopy(match.context.locale).confirmed.title }, ...NOINDEX] }),
  component: Confirmed,
})

function Confirmed() {
  const copy = newsletterCopy(useLocale().locale)
  return (
    <NewsletterStatus icon={<MailCheck />} title={copy.confirmed.title} action={<HomeButton label={copy.home} />}>
      <p className="text-lg text-muted-foreground">{copy.confirmed.text}</p>
    </NewsletterStatus>
  )
}
