/** A confirm or unsubscribe link that did not work: `?reason=invalid|expired|error`. */
import { createFileRoute } from '@tanstack/react-router'
import { CircleAlert } from 'lucide-react'

import { HomeButton, NewsletterStatus, NOINDEX } from '@/components/newsletter/newsletter-status'
import { useLocale } from '@/lib/i18n/queries'
import { newsletterCopy } from '@/lib/newsletter/copy'
import { parseLinkError } from '@/lib/newsletter/links'

export const Route = createFileRoute('/{-$locale}/newsletter/error')({
  validateSearch: (search: Record<string, unknown>) => ({ reason: parseLinkError(search.reason) }),
  head: ({ match }) => ({ meta: [{ title: newsletterCopy(match.context.locale).failed.title }, ...NOINDEX] }),
  component: LinkError,
})

function LinkError() {
  const { reason } = Route.useSearch()
  const copy = newsletterCopy(useLocale().locale)
  const text = reason === 'expired' ? copy.failed.expired : reason === 'error' ? copy.error : copy.failed.invalid
  return (
    <NewsletterStatus icon={<CircleAlert />} tone="error" title={copy.failed.title} action={<HomeButton label={copy.home} />}>
      <p className="text-lg text-muted-foreground">{text}</p>
    </NewsletterStatus>
  )
}
