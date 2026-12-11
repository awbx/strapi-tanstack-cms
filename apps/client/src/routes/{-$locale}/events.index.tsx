/**
 * Events list: `?page=` and `?category=` (nuqs).
 */
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { createSerializer, useQueryStates } from 'nuqs'
import { useDeferredValue } from 'react'

import { EventCard, isPastEvent, type EventSummary } from '@/components/content/event-card'
import { ListEmpty, ListHeader } from '@/components/content/list-layout'
import { ContentContainer } from '@/components/layout/content-container'
import { CategoryFilter, ListPagination } from '@/components/lists/list-controls'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { searchValidator } from '@/lib/search'

import { useLocale, useLocalizeHref } from '@/lib/i18n/queries'
import { sharedPage } from '@/lib/i18n/routing'
import { breadcrumbJsonLd, jsonLd } from '@/lib/utils/json-ld'
import { seoHead } from '@/lib/utils/meta'

import { categoryQueries } from '../-queries'
import { homeCrumb, loadSeoSite } from '../-seo'
import { eventQueries, eventsSearch } from '../events/-queries'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'

const serialize = createSerializer(eventsSearch)
// Wrapped in an arrow below: passed directly, the generic call leaves the
// route's search type as {} (inference inside createFileRoute's options).
const validate = searchValidator(eventsSearch)

export const Route = createFileRoute('/{-$locale}/events/')({
  validateSearch: (search: Record<string, unknown>) => validate(search),
  loaderDeps: ({ search }) => ({
    page: search.page ?? eventsSearch.page.defaultValue,
    category: search.category ?? null,
  }),
  loader: async ({ context, deps }) => {
    const { queryClient, locale } = context
    const [site] = await Promise.all([
      loadSeoSite(context),
      queryClient.ensureQueryData(eventQueries.list({ ...deps, locale })),
      queryClient.ensureQueryData(categoryQueries.list(locale)),
    ])
    return { site, ...sharedPage('/events', context) }
  },
  head: ({ loaderData, match }) => {
    const t = translatorOf(match.context)
    if (!loaderData) return { meta: [{ title: t('events.title') }] }
    const { site, links } = loaderData
    return seoHead({
      title: t('events.title'),
      description: t('events.metaDescription'),
      languages: { links },
      site,
      jsonLd: (url) => [jsonLd(breadcrumbJsonLd([homeCrumb(site, t), { name: t('events.title'), path: url }], site.origin))],
    })
  },
  component: EventsPage,
})

function EventsPage() {
  const [{ page, category }, setSearch] = useQueryStates(eventsSearch, { history: 'push' })
  const { locale } = useLocale()
  const localize = useLocalizeHref()
  const t = useT()
  // Query with deferred params: React keeps the current list on screen while
  // the next one loads, instead of suspending to the route's fallback.
  const deferredPage = useDeferredValue(page)
  const deferredCategory = useDeferredValue(category)
  const stale = page !== deferredPage || category !== deferredCategory
  const { data: events, meta } = useSuspenseQuery(
    eventQueries.list({ page: deferredPage, category: deferredCategory, locale }),
  ).data
  const categories = useSuspenseQuery(categoryQueries.list(locale)).data.data

  const categoryName = categories.find((c) => c.slug === deferredCategory)?.name
  const upcoming = events.filter((event) => !isPastEvent(event))
  const past = events.filter((event) => isPastEvent(event))

  return (
    <ContentContainer className="py-16 sm:py-24">
      <ListHeader title={t('events.title')} description={t('events.description')} />
      <div className="mt-10 mb-12 border-b pb-6 sm:mt-14">
        <CategoryFilter
          categories={categories}
          value={category}
          hrefFor={(c) => localize(serialize('/events', { category: c }))}
          onSelect={(c) => void setSearch({ category: c, page: null })}
        />
      </div>

      <div aria-busy={stale} className={cn('motion-safe:transition-opacity', stale && 'opacity-60')}>
        {events.length === 0 ? (
          <ListEmpty
            title={categoryName ? t('events.emptyIn', { category: categoryName }) : t('events.empty')}
            description={t('events.emptyText')}
          >
            <Button asChild size="lg">
              <a
                href={localize(serialize('/events', {}))}
                onClick={(event) => {
                  event.preventDefault()
                  void setSearch({ category: null, page: null })
                }}
              >
                {t('events.showAll')}
              </a>
            </Button>
          </ListEmpty>
        ) : (
          <div className="space-y-16">
            {upcoming.length > 0 && <EventGroup title={t('events.upcoming')} events={upcoming} hideTitle={past.length === 0} />}
            {past.length > 0 && <EventGroup title={t('events.past')} events={past} hideTitle={upcoming.length === 0} />}
          </div>
        )}

        <ListPagination
          page={deferredPage}
          pageCount={meta.pagination.pageCount}
          hrefFor={(p) => localize(serialize('/events', { page: p, category }))}
          onSelect={(p) => void setSearch({ page: p }, { scroll: true })}
        />
      </div>
    </ContentContainer>
  )
}

/** A run of events; its heading only shows when the list has both runs. */
function EventGroup({ title, events, hideTitle }: { title: string; events: EventSummary[]; hideTitle: boolean }) {
  return (
    <section aria-label={hideTitle ? title : undefined}>
      {!hideTitle && <h2 className="mb-6 text-2xl font-semibold">{title}</h2>}
      <ul className="grid gap-4">
        {events.map((event) => (
          <li key={event.slug ?? event.title}>
            <EventCard event={event} headingLevel={hideTitle ? 'h2' : 'h3'} />
          </li>
        ))}
      </ul>
    </section>
  )
}
