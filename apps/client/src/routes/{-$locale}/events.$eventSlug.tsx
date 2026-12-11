/**
 * Event detail.
 */
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, notFound } from '@tanstack/react-router'

import { usePreview } from '@/lib/preview/queries'
import { ArrowUpRight, CalendarDays, MapPin, Users } from 'lucide-react'
import type * as React from 'react'

import { BackLink } from '@/components/content/back-link'
import { CategoryBadge } from '@/components/content/category-badge'
import { CoverImage } from '@/components/content/cover-image'
import { DateTile, formatTime, sameDay } from '@/components/content/date-tile'
import { EventStatus, isPastEvent } from '@/components/content/event-card'
import { Prose } from '@/components/content/prose'
import { ContentContainer } from '@/components/layout/content-container'
import { Button } from '@/components/ui/button'
import { breadcrumbJsonLd, eventJsonLd, jsonLd } from '@/lib/utils/json-ld'
import { seoHead } from '@/lib/utils/meta'

import { FallbackNotice, useContentLang } from '@/components/i18n/fallback-notice'
import { localizeHref } from '@/lib/i18n/locales'
import { useLocale } from '@/lib/i18n/queries'
import { localizedDocument } from '@/lib/i18n/routing'

import { langOf } from '../-page'
import { homeCrumb, loadSeoSite } from '../-seo'
import { eventPath, eventQueries } from '../events/-queries'
import { NotFoundPage } from '@/components/status/error-page'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'

export const Route = createFileRoute('/{-$locale}/events/$eventSlug')({
  loader: async ({ context, params }) => {
    const event = (await context.queryClient.ensureQueryData(eventQueries.bySlug(params.eventSlug, langOf(context), context.preview))).data[0]
    if (!event) throw notFound()
    const site = await loadSeoSite(context)
    const { metadata, title, excerpt, startDate, endDate, location, organizer, eventStatus, registrationUrl, locale, coverImage } = event
    return {
      event: { metadata, title, excerpt, startDate, endDate, location, organizer, eventStatus, registrationUrl, locale, coverImage },
      site,
      listPath: localizeHref('/events', context.locale, context.localeConfig),
      ...localizedDocument(event, eventPath, context),
    }
  },
  head: ({ loaderData, match }) => {
    const t = translatorOf(match.context)
    if (!loaderData) return { meta: [{ title: t('events.notFound') }] }
    const { event, site, links, alternates, listPath } = loaderData
    return seoHead({
      metadata: event.metadata,
      title: event.title,
      description: event.excerpt,
      languages: { links },
      site,
      images: [event.coverImage],
      jsonLd: (url) => [
        jsonLd(
          eventJsonLd(
            {
              ...event,
              excerpt: event.excerpt || event.metadata?.metaDescription,
              images: [event.metadata?.shareImage?.url, event.coverImage?.url],
            },
            { url, site },
          ),
        ),
        jsonLd(
          breadcrumbJsonLd(
            [homeCrumb(site, t), { name: t('events.title'), path: listPath }, { name: event.title, path: alternates?.[site.locale] ?? url }],
            site.origin,
          ),
        ),
      ],
    })
  },
  component: EventDetailPage,
  notFoundComponent: EventNotFound,
})

function EventNotFound() {
  const t = useT()
  return <NotFoundPage title={t('events.notFound')} description={t('events.notFoundText')} back={{ to: '/{-$locale}/events', label: t('events.all') }} />
}

function EventDetailPage() {
  const { eventSlug } = Route.useParams()
  const { locale, config } = useLocale()
  const event = useSuspenseQuery(eventQueries.bySlug(eventSlug, { locale, defaultLocale: config.defaultLocale }, usePreview())).data.data[0]
  const lang = useContentLang(event)
  const t = useT()
  if (!event) return null
  const past = isPastEvent(event)

  return (
    <>
    <FallbackNotice document={event} kind="event" />
    <article lang={lang} className="pb-24">
      <ContentContainer className="pt-12 sm:pt-16 lg:pt-24">
        <BackLink to="/{-$locale}/events">{t('events.all')}</BackLink>
        <header className="mt-10 flex flex-col gap-6 sm:flex-row sm:items-start sm:gap-10">
          <DateTile date={event.startDate} size="lg" muted={past} />
          <div className="min-w-0 max-w-4xl">
            <div className="flex flex-wrap items-center gap-2 empty:hidden">
              {event.category && <CategoryBadge>{event.category.name}</CategoryBadge>}
              <EventStatus event={event} />
            </div>
            <h1 className="mt-4 text-4xl leading-[1.05] font-semibold sm:text-5xl lg:text-6xl">{event.title}</h1>
            {event.excerpt && (
              <p className="mt-5 max-w-2xl text-pretty text-xl leading-relaxed text-muted-foreground">{event.excerpt}</p>
            )}
          </div>
        </header>

        {event.coverImage && (
          <CoverImage image={event.coverImage} title={event.title} eager sizes="(min-width: 80rem) 80rem, 100vw" className="mt-12 max-h-[34rem] sm:mt-16" />
        )}

        <div className="mt-12 grid gap-12 sm:mt-16 lg:grid-cols-12 lg:gap-16">
          <aside className="lg:order-last lg:col-span-4">
            <div className="rounded-2xl border bg-card p-6 lg:sticky lg:top-24">
              <h2 className="sr-only">{t('events.details')}</h2>
              <dl className="grid gap-5 text-sm">
                <Detail icon={CalendarDays} label={t('events.when')}>
                  <EventWhen start={event.startDate} end={event.endDate} />
                </Detail>
                {event.location && (
                  <Detail icon={MapPin} label={t('events.where')}>
                    {event.location}
                  </Detail>
                )}
                {event.organizer && (
                  <Detail icon={Users} label={t('events.organisedBy')}>
                    {event.organizer}
                  </Detail>
                )}
              </dl>
              {event.registrationUrl && !past && (
                <Button asChild size="lg" className="mt-6 w-full">
                  <a href={event.registrationUrl} target="_blank" rel="noopener noreferrer">
                    {t('events.register')}
                    <ArrowUpRight aria-hidden />
                    <span className="sr-only">{t('content.newTab')}</span>
                  </a>
                </Button>
              )}
            </div>
          </aside>
          <div className="lg:col-span-8">
            {event.description ? (
              <Prose source={event.description} />
            ) : (
              <p className="max-w-prose text-lg text-muted-foreground">{t('events.programme')}</p>
            )}
          </div>
        </div>
      </ContentContainer>
    </article>
    </>
  )
}

function Detail({
  icon: Icon,
  label,
  children,
}: {
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  label: string
  children: React.ReactNode
}) {
  return (
    // dt and dd straight in the dl's div (the icon goes in the term).
    <div>
      <dt className="flex items-center gap-3 text-muted-foreground">
        <Icon aria-hidden className="size-4 shrink-0 text-primary" />
        {label}
      </dt>
      <dd className="mt-1 pl-7 font-medium">{children}</dd>
    </div>
  )
}

/** One day: the date, then the hours. Several days: start and end, each with its time. */
function EventWhen({ start, end }: { start: string; end?: string | null }) {
  const t = useT()
  if (end && !sameDay(start, end)) {
    return (
      <>
        <span className="block">{t('events.from', { date: t.dateTime(start) })}</span>
        <span className="block">{t('events.to', { date: t.dateTime(end) })}</span>
      </>
    )
  }
  const startTime = formatTime(start, t.locale)
  return (
    <>
      <span className="block">{t.date(start, 'long')}</span>
      <span className="block text-muted-foreground">
        {end ? t('events.timeRange', { start: startTime.replace(/ UTC$/, ''), end: formatTime(end, t.locale) }) : startTime}
      </span>
    </>
  )
}
