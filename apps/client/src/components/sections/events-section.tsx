/**
 * Events Section component
 * Renders a preview of events embedded in a page dynamic zone: the
 * CMS-configured title and description, the next events (or all, when
 * `upcomingOnly` is off) as date-first rows, and a link to the full listing.
 */
import { useQuery } from '@tanstack/react-query'

import { EventCard, isPastEvent } from '@/components/content/event-card'
import { ContentHeading, PreviewSkeleton } from '@/components/content/section-preview'
import { ContentContainer } from '@/components/layout/content-container'
import { useLocale } from '@/lib/i18n/queries'
import type { SectionOf } from '@/lib/strapi/types'
import { eventQueries } from '@/routes/events/-queries'
import { useT } from '@/lib/i18n/use-t'

export function EventsSection(data: SectionOf<'sections.events-section'>) {
  const { locale } = useLocale()
  // Not prefetched by the page loader: loads after the page, behind a skeleton.
  const { data: result, isPending } = useQuery(eventQueries.list({ page: 1, category: null, locale }))
  const t = useT()
  const count = data.eventsCount ?? 3
  const events = (result?.data ?? []).filter((event) => !data.upcomingOnly || !isPastEvent(event)).slice(0, count)
  if (!isPending && events.length === 0 && !data.title) return null

  return (
    <section className="bg-muted/50 py-20 sm:py-28">
      <ContentContainer>
        <ContentHeading title={data.title} description={data.description} link={data.viewAllLink} />
        {isPending ? (
          <PreviewSkeleton count={Math.min(count, 3)} className="gap-4" itemClassName="h-32" />
        ) : events.length > 0 ? (
          <ul className="grid gap-4">
            {events.map((event) => (
              <li key={event.documentId}>
                <EventCard event={event} headingLevel="h3" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">
            {data.upcomingOnly ? t('events.sectionEmptyUpcoming') : t('events.sectionEmpty')}
          </p>
        )}
      </ContentContainer>
    </section>
  )
}
