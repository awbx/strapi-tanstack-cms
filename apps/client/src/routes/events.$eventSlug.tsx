/**
 * Event detail.
 */
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, notFound } from '@tanstack/react-router'

import { usePreview } from '@/lib/preview/queries'
import { formatDateTime } from '@/lib/utils/date'
import { strapiMetadataToMeta } from '@/lib/utils/meta'
import { normalizeStrapiUrl } from '@/lib/utils/url'

import { eventQueries, eventStatusColors } from './events/-queries'

export const Route = createFileRoute('/events/$eventSlug')({
  loader: async ({ context: { queryClient, preview }, params }) => {
    const event = (await queryClient.ensureQueryData(eventQueries.bySlug(params.eventSlug, preview))).data[0]
    if (!event) throw notFound()
    return { metadata: event.metadata, title: event.title, excerpt: event.excerpt }
  },
  head: ({ loaderData }) => ({
    meta: loaderData
      ? strapiMetadataToMeta(loaderData.metadata ?? undefined, {
          defaultTitle: loaderData.title,
          defaultDescription: loaderData.excerpt ?? undefined,
        })
      : [{ title: 'Event Not Found' }],
  }),
  component: EventDetailPage,
  notFoundComponent: () => (
    <div className="container mx-auto py-16 text-center">
      <h1 className="text-4xl font-bold mb-4">Event Not Found</h1>
      <a href="/events" className="text-blue-600 hover:underline">
        Back to Events
      </a>
    </div>
  ),
})

function EventDetailPage() {
  const { eventSlug } = Route.useParams()
  const event = useSuspenseQuery(eventQueries.bySlug(eventSlug, usePreview())).data.data[0]
  if (!event) return null

  return (
    <div className="container mx-auto py-16 max-w-3xl">
      <div className="flex items-center gap-2 mb-4">
        <span
          className={`text-sm font-medium px-3 py-1 rounded-full ${eventStatusColors[event.eventStatus] ?? eventStatusColors.upcoming}`}
        >
          {event.eventStatus}
        </span>
        {event.isFeatured && (
          <span className="text-sm font-medium px-3 py-1 rounded-full bg-yellow-100 text-yellow-800">Featured</span>
        )}
        {event.category && <span className="text-sm text-blue-600 font-medium">{event.category.name}</span>}
      </div>
      <h1 className="text-4xl font-bold mb-6">{event.title}</h1>
      {event.coverImage && (
        <img
          src={normalizeStrapiUrl(event.coverImage.url)}
          alt={event.coverImage.alternativeText ?? event.title}
          className="w-full rounded-lg mb-8"
        />
      )}
      <div className="bg-gray-50 rounded-lg p-6 mb-8 space-y-3">
        <div className="flex gap-3">
          <span className="font-medium text-gray-700 w-24">Start</span>
          <span>{formatDateTime(event.startDate)}</span>
        </div>
        {event.endDate && (
          <div className="flex gap-3">
            <span className="font-medium text-gray-700 w-24">End</span>
            <span>{formatDateTime(event.endDate)}</span>
          </div>
        )}
        {event.location && (
          <div className="flex gap-3">
            <span className="font-medium text-gray-700 w-24">Location</span>
            <span>{event.location}</span>
          </div>
        )}
        {event.organizer && (
          <div className="flex gap-3">
            <span className="font-medium text-gray-700 w-24">Organizer</span>
            <span>{event.organizer}</span>
          </div>
        )}
      </div>
      {event.excerpt && <p className="text-xl text-gray-600 mb-8">{event.excerpt}</p>}
      {event.description && (
        <div className="prose prose-lg max-w-none mb-8">
          {/* TODO: render Lexical rich text nodes */}
          <p className="text-gray-500 italic">Rich text content rendering not yet implemented.</p>
        </div>
      )}
      {event.registrationUrl && (
        <a
          href={event.registrationUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block bg-blue-600 text-white px-8 py-3 rounded-lg font-medium hover:bg-blue-700"
        >
          Register Now
        </a>
      )}
    </div>
  )
}
