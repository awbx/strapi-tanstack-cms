/**
 * The newsletter sign-up section: the editor's title and text beside the
 * email field, on a card. Double opt-in: the visitor gets an email with a
 * confirmation link (README "Newsletter").
 *
 * Component: sections.newsletter-signup
 */
import { NEWSLETTER_FEATURES } from '@cms/shared'
import { useId } from 'react'

import { SectionContainer } from '@/components/generic/section-container'
import { Text } from '@/components/generic/text'
import { NewsletterForm, type NewsletterSubmit } from '@/components/newsletter/lazy-newsletter-form'
import type { SectionOf } from '@/lib/strapi/types'

export function NewsletterSignup(props: SectionOf<'sections.newsletter-signup'> & { submit?: NewsletterSubmit }) {
  const { title, text, buttonLabel, successText, submit } = props
  const titleId = useId()
  // Switched off (FEATURES.newsletter): the section renders nothing.
  if (!NEWSLETTER_FEATURES.enabled) return null

  return (
    <SectionContainer layout="compact" aria-labelledby={title ? titleId : undefined}>
      <div className="grid grid-cols-1 items-center gap-8 rounded-2xl border border-border bg-card p-8 shadow-sm sm:p-12 lg:grid-cols-2 lg:gap-16 lg:p-14">
        <div className="flex flex-col gap-3">
          {title && (
            <Text variant="h2" id={titleId} className="lg:text-4xl">
              {title}
            </Text>
          )}
          {text && <Text className="text-muted-foreground">{text}</Text>}
        </div>
        <NewsletterForm
          source="section"
          buttonLabel={buttonLabel}
          successText={successText}
          labelledBy={title ? titleId : undefined}
          submit={submit}
        />
      </div>
    </SectionContainer>
  )
}
