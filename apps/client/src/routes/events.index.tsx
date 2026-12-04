/**
 * Events listing route
 */

import { createFileRoute } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { strapiClient } from '@/lib/strapi/fetcher'
import type { StrapiCollectionResponse, StrapiEvent } from '@/lib/strapi/generated/types'
import { eventPopulate } from '@/lib/strapi/populations'

const fetchEvents = createServerFn({ method: 'GET' }).handler(async () => {
  const response = await strapiClient<StrapiCollectionResponse<StrapiEvent>>('events', {
    populate: eventPopulate,
    sort: ['startDate:asc'],
    pagination: { page: 1, pageSize: 12 },
  })
  return response?.data ?? []
})

const statusColors: Record<string, string> = {
  upcoming: 'bg-green-100 text-green-800',
  ongoing: 'bg-blue-100 text-blue-800',
  past: 'bg-gray-100 text-gray-800',
  cancelled: 'bg-red-100 text-red-800',
}

export const Route = createFileRoute('/events')({
  loader: () => fetchEvents(),
  head: () => ({
    meta: [
      { title: 'Events' },
      { name: 'description', content: 'Browse all upcoming events.' },
    ],
  }),
  component: EventsPage,
})

function EventsPage() {
  const events = Route.useLoaderData()

  if (events.length === 0) {
    return (
      <div className="container mx-auto py-16 text-center">
        <h1 className="text-4xl font-bold mb-4">Events</h1>
        <p className="text-gray-600">No events found.</p>
      </div>
    )
  }

  return (
    <div className="container mx-auto py-16">
      <h1 className="text-4xl font-bold mb-8">Events</h1>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
        {events.map((event) => (
          <article key={event.documentId} className="border rounded-lg overflow-hidden">
            {event.coverImage && (
              <img
                src={`${import.meta.env.VITE_STRAPI_URL ?? 'http://localhost:1337'}${event.coverImage.url}`}
                alt={event.coverImage.alternativeText ?? event.title}
                className="w-full h-48 object-cover"
              />
            )}
            <div className="p-6">
              <div className="flex items-center gap-2 mb-2">
                <span className={`text-xs font-medium px-2 py-1 rounded-full ${statusColors[event.eventStatus] ?? statusColors.upcoming}`}>
                  {event.eventStatus}
                </span>
                {event.isFeatured && (
                  <span className="text-xs font-medium px-2 py-1 rounded-full bg-yellow-100 text-yellow-800">
                    Featured
                  </span>
                )}
              </div>
              {event.category && (
                <span className="text-sm text-blue-600 font-medium">{event.category.name}</span>
              )}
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
    </div>
  )
}
