/**
 * Renders a page's `contentSections` dynamic zone.
 *
 * `Section` is the union `pagePopulate` narrows to (discriminated on
 * `__component`), so the switch is exhaustive: a new section type in Strapi
 * (after `pnpm cms-types`) is a compile error here until it is rendered.
 */
import type { Section } from '@/lib/strapi/types'

import { ArticlesSection } from './sections/articles-section'
import { BottomActions } from './sections/bottom-actions'
import { ContactForm } from './sections/contact-form'
import { EventsSection } from './sections/events-section'
import { FeatureColumnsGroup } from './sections/feature-columns-group'
import { FeatureRowsGroup } from './sections/feature-rows-group'
import { FormSection } from './sections/form-section'
import { Hero } from './sections/hero'
import { LargeVideo } from './sections/large-video'
import { LeadForm } from './sections/lead-form'
import { NewsletterSignup } from './sections/newsletter-signup'
import { Pricing } from './sections/pricing'
import { RichText } from './sections/rich-text'
import { SharedSection } from './sections/shared-section'
import { TestimonialsGroup } from './sections/testimonials-group'

export function renderSection(section: Section, key: string) {
  switch (section.__component) {
    case 'sections.articles-section':
      return <ArticlesSection key={key} {...section} />
    case 'sections.bottom-actions':
      return <BottomActions key={key} {...section} />
    case 'sections.contact-form':
      return <ContactForm key={key} {...section} />
    case 'sections.events-section':
      return <EventsSection key={key} {...section} />
    case 'sections.feature-columns-group':
      return <FeatureColumnsGroup key={key} {...section} />
    case 'sections.feature-rows-group':
      return <FeatureRowsGroup key={key} {...section} />
    case 'sections.hero':
      return <Hero key={key} {...section} />
    case 'sections.large-video':
      return <LargeVideo key={key} {...section} />
    case 'sections.lead-form':
      return <LeadForm key={key} {...section} />
    case 'sections.newsletter-signup':
      return <NewsletterSignup key={key} {...section} />
    case 'sections.pricing':
      return <Pricing key={key} {...section} />
    case 'sections.rich-text':
      return <RichText key={key} {...section} />
    case 'sections.shared-section':
      return <SharedSection key={key} {...section} />
    case 'sections.testimonials-group':
      return <TestimonialsGroup key={key} {...section} />
    case 'sections.form':
      return <FormSection key={key} {...section} />
    default:
      return unknownSection(section)
  }
}

/** Compile-time exhaustiveness; at run time (stale client, newer Strapi) render nothing. */
function unknownSection(section: never): null {
  console.warn(`Unknown section type: ${(section as { __component?: string }).__component}`)
  return null
}

export function BlockManager({ sections }: { sections: ReadonlyArray<Section> }) {
  if (sections.length === 0) return null
  return <>{sections.map((section) => renderSection(section, `${section.__component}_${section.id}`))}</>
}
