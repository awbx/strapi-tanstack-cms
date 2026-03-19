/**
 * Event detail route
 */

import { createFileRoute } from '@tanstack/react-router'
import { strapiClient } from '@/lib/strapi/fetcher'
import type { StrapiCollectionResponse, StrapiEvent } from '@/lib/strapi/generated/types'
import { eventPopulate } from '@/lib/strapi/populations'

async function fetchEventBySlug(slug: string): Promise<StrapiEvent> {
  const response = await strapiClient<StrapiCollectionResponse<StrapiEvent>>('events', {
    filters: { slug },
    populate: eventPopulate,
  })
  if (!response?.data || response.data.length === 0) {
    throw new Error('Event not found')
  }
  return response.data[0]
}

const statusColors: Record<string, string> = {
  upcoming: 'bg-green-100 text-green-800',
  ongoing: 'bg-blue-100 text-blue-800',
  past: 'bg-gray-100 text-gray-800',
  cancelled: 'bg-red-100 text-red-800',
}

export const Route = createFileRoute('/events/$eventSlug')({
  loader: ({ params }) => fetchEventBySlug(params.eventSlug),
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData?.metadata?.metaTitle ?? loaderData?.title },
      { name: 'description', content: loaderData?.metadata?.metaDescription ?? loaderData?.excerpt ?? '' },
      { property: 'og:title', content: loaderData?.metadata?.metaTitle ?? loaderData?.title },
      ...(loaderData?.metadata?.shareImage
        ? [{ property: 'og:image', content: `${import.meta.env.VITE_STRAPI_URL ?? 'http://localhost:1337'}${loaderData.metadata.shareImage.url}` }]
        : []),
      { name: 'twitter:card', content: loaderData?.metadata?.twitterCardType ?? 'summary' },
    ],
  }),
  component: EventDetailPage,
  errorComponent: ({ error }) => (
    <div className="container mx-auto py-16 text-center">
      <h1 className="text-4xl font-bold mb-4">Event Not Found</h1>
      <p className="text-gray-600 mb-8">{error.message}</p>
      <a href="/events" className="text-blue-600 hover:underline">Back to Events</a>
    </div>
  ),
})

function EventDetailPage() {
  const event = Route.useLoaderData()

  return (
    <div className="container mx-auto py-16 max-w-3xl">
      <div className="flex items-center gap-2 mb-4">
        <span className={`text-sm font-medium px-3 py-1 rounded-full ${statusColors[event.eventStatus] ?? statusColors.upcoming}`}>
          {event.eventStatus}
        </span>
        {event.isFeatured && (
          <span className="text-sm font-medium px-3 py-1 rounded-full bg-yellow-100 text-yellow-800">
            Featured
          </span>
        )}
        {event.category && (
          <span className="text-sm text-blue-600 font-medium">{event.category.name}</span>
        )}
      </div>
      <h1 className="text-4xl font-bold mb-6">{event.title}</h1>
      {event.coverImage && (
        <img
          src={`${import.meta.env.VITE_STRAPI_URL ?? 'http://localhost:1337'}${event.coverImage.url}`}
          alt={event.coverImage.alternativeText ?? event.title}
          className="w-full rounded-lg mb-8"
        />
      )}
      <div className="bg-gray-50 rounded-lg p-6 mb-8 space-y-3">
        <div className="flex gap-3">
          <span className="font-medium text-gray-700 w-24">Start</span>
          <span>{new Date(event.startDate).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}</span>
        </div>
        {event.endDate && (
          <div className="flex gap-3">
            <span className="font-medium text-gray-700 w-24">End</span>
            <span>{new Date(event.endDate).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}</span>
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
      {event.excerpt && (
        <p className="text-xl text-gray-600 mb-8">{event.excerpt}</p>
      )}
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
