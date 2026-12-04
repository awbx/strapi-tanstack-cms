/**
 * Events list: `?page=` and `?category=` (nuqs).
 */
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { createSerializer, useQueryStates } from 'nuqs'

import { CategoryFilter, ListPagination } from '@/components/lists/list-controls'
import { searchValidator } from '@/lib/search'
import { normalizeStrapiUrl } from '@/lib/utils/url'

import { categoryQueries } from './-queries'
import { eventQueries, eventsSearch, eventStatusColors } from './events/-queries'

const serialize = createSerializer(eventsSearch)
// Wrapped in an arrow below: passed directly, the generic call leaves the
// route's search type as {} (inference inside createFileRoute's options).
const validate = searchValidator(eventsSearch)

export const Route = createFileRoute('/events/')({
  validateSearch: (search: Record<string, unknown>) => validate(search),
  loaderDeps: ({ search }) => ({
    page: search.page ?? eventsSearch.page.defaultValue,
    category: search.category ?? null,
  }),
  loader: async ({ context: { queryClient }, deps }) => {
    await Promise.all([
      queryClient.ensureQueryData(eventQueries.list(deps)),
      queryClient.ensureQueryData(categoryQueries.list()),
    ])
  },
  head: () => ({
    meta: [{ title: 'Events' }, { name: 'description', content: 'Browse all upcoming events.' }],
  }),
  component: EventsPage,
})

function EventsPage() {
  const [{ page, category }, setSearch] = useQueryStates(eventsSearch, { history: 'push', scroll: true })
  const { data: events, meta } = useSuspenseQuery(eventQueries.list({ page, category })).data
  const categories = useSuspenseQuery(categoryQueries.list()).data.data

  return (
    <div className="container mx-auto py-16">
      <h1 className="text-4xl font-bold mb-8">Events</h1>
      <CategoryFilter
        categories={categories}
        value={category}
        hrefFor={(c) => serialize('/events', { category: c })}
        onSelect={(c) => void setSearch({ category: c, page: null })}
      />

      {events.length === 0 ? (
        <p className="text-gray-600">No events found.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {events.map((event) => (
            <article key={event.documentId} className="border rounded-lg overflow-hidden">
              {event.coverImage && (
                <img
                  src={normalizeStrapiUrl(event.coverImage.url)}
                  alt={event.coverImage.alternativeText ?? event.title}
                  className="w-full h-48 object-cover"
                />
              )}
              <div className="p-6">
                <div className="flex items-center gap-2 mb-2">
                  <span
                    className={`text-xs font-medium px-2 py-1 rounded-full ${eventStatusColors[event.eventStatus] ?? eventStatusColors.upcoming}`}
                  >
                    {event.eventStatus}
                  </span>
                  {event.isFeatured && (
                    <span className="text-xs font-medium px-2 py-1 rounded-full bg-yellow-100 text-yellow-800">
                      Featured
                    </span>
                  )}
                </div>
                {event.category && <span className="text-sm text-blue-600 font-medium">{event.category.name}</span>}
                <h2 className="text-xl font-semibold mt-2 mb-3">
                  <a href={`/events/${event.slug}`} className="hover:text-blue-600">
                    {event.title}
                  </a>
                </h2>
                {event.excerpt && <p className="text-gray-600 text-sm mb-4">{event.excerpt}</p>}
                <div className="text-sm text-gray-500 space-y-1">
                  <div>{new Date(event.startDate).toLocaleDateString(undefined, { dateStyle: 'medium' })}</div>
                  {event.location && <div>{event.location}</div>}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <ListPagination
        page={page}
        pageCount={meta.pagination.pageCount}
        hrefFor={(p) => serialize('/events', { page: p, category })}
        onSelect={(p) => void setSearch({ page: p })}
      />
    </div>
  )
}
