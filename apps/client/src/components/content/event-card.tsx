import { Link } from '@tanstack/react-router'
import { Clock, MapPin } from 'lucide-react'

import { cn } from '@/lib/utils'

import { CategoryBadge } from './category-badge'
import { DateTile, formatDay, formatTime } from './date-tile'
import { useT } from '@/lib/i18n/use-t'

/** The fields a card needs, as the list query returns them. */
export interface EventSummary {
  title: string
  slug: string | null
  excerpt?: string | null
  startDate: string
  location?: string | null
  eventStatus?: string | null
  isFeatured?: boolean | null
  category?: { name: string } | null
}

/** Past and cancelled events are shown quieter than the ones still to come. */
export function isPastEvent(event: Pick<EventSummary, 'eventStatus'>) {
  return event.eventStatus === 'past' || event.eventStatus === 'cancelled'
}

const STATUSES = ['ongoing', 'past', 'cancelled'] as const

/** A pill for the states worth pointing out (upcoming is the default, unlabelled). */
export function EventStatus({ event, className }: { event: Pick<EventSummary, 'eventStatus' | 'isFeatured'>; className?: string }) {
  const t = useT()
  const status = STATUSES.find((s) => s === event.eventStatus)
  const label = status ? t(`events.status.${status}`) : undefined
  if (!label && !event.isFeatured) return null
  return (
    <span className={cn('flex flex-wrap gap-2', className)}>
      {label && (
        <span
          className={cn(
            'inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold',
            event.eventStatus === 'ongoing' && 'bg-primary text-primary-foreground',
            event.eventStatus === 'past' && 'bg-muted text-muted-foreground',
            event.eventStatus === 'cancelled' && 'bg-destructive/10 text-destructive line-through decoration-1',
          )}
        >
          {label}
        </span>
      )}
      {event.isFeatured && (
        <span className="inline-flex items-center rounded-full border border-primary/30 px-3 py-1 text-xs font-semibold text-primary">
          {t('events.featured')}
        </span>
      )}
    </span>
  )
}

/*
 * A row with the date first. The whole row is one link (the title's,
 * stretched), so the focus ring goes on the row.
 */
export function EventCard({ event, headingLevel = 'h2' }: { event: EventSummary; headingLevel?: 'h2' | 'h3' }) {
  const Heading = headingLevel
  const past = isPastEvent(event)
  const t = useT()
  return (
    <article
      className={cn(
        'group relative flex gap-5 rounded-2xl border bg-card p-5 transition-colors hover:border-primary/40 sm:gap-8 sm:p-6',
        'has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring has-[a:focus-visible]:ring-offset-2 has-[a:focus-visible]:ring-offset-background',
        past && 'bg-transparent',
      )}
    >
      <DateTile date={event.startDate} muted={past} />
      <div className="flex min-w-0 flex-1 flex-col gap-4 md:flex-row md:items-start md:justify-between md:gap-8">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2 empty:hidden">
            {event.category && <CategoryBadge>{event.category.name}</CategoryBadge>}
            <EventStatus event={event} />
          </div>
          <Heading className={cn('text-xl leading-snug font-semibold sm:text-2xl', past && 'text-muted-foreground')}>
            <Link
              to="/{-$locale}/events/$eventSlug"
              params={{ eventSlug: event.slug ?? '' }}
              className="decoration-primary decoration-2 underline-offset-4 outline-none group-hover:underline after:absolute after:inset-0"
            >
              {event.title}
            </Link>
          </Heading>
          {event.excerpt && <p className="mt-2 line-clamp-2 max-w-prose text-pretty text-muted-foreground">{event.excerpt}</p>}
        </div>
        <dl className="grid shrink-0 gap-1.5 text-sm text-muted-foreground md:w-48 md:pt-1">
          <div className="flex items-center gap-2">
            <dt className="sr-only">{t('events.when')}</dt>
            <Clock aria-hidden className="size-4 shrink-0 text-primary/80" />
            <dd>
              {t('events.dayTime', { day: formatDay(event.startDate, t.locale), time: formatTime(event.startDate, t.locale) })}
            </dd>
          </div>
          {event.location && (
            <div className="flex items-center gap-2">
              <dt className="sr-only">{t('events.where')}</dt>
              <MapPin aria-hidden className="size-4 shrink-0 text-primary/80" />
              <dd className="truncate">{event.location}</dd>
            </div>
          )}
        </dl>
      </div>
    </article>
  )
}
