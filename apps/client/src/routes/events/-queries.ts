/**
 * Event query factories and the list's URL state (`/events`, `/events/$eventSlug`).
 */
import { eventPopulate } from '@cms/strapi-client/presets'
import { parseAsInteger, parseAsString } from 'nuqs'

import { $api } from '@/lib/api'

export const EVENTS_PAGE_SIZE = 12

/** `/events?page=2&category=meetups` */
export const eventsSearch = {
  page: parseAsInteger.withDefault(1),
  category: parseAsString,
}

export interface EventListParams {
  page: number
  category: string | null
}

export const eventQueries = {
  /** Cards: cover, category name and slug, dates and status; no SEO metadata. */
  list: ({ page, category }: EventListParams) =>
    $api.queryOptions('get', '/events', {
      params: {
        query: {
          fields: ['title', 'slug', 'excerpt', 'startDate', 'location', 'eventStatus', 'isFeatured'],
          populate: { coverImage: true, category: { fields: ['name', 'slug'] } },
          filters: category ? { category: { slug: { $eq: category } } } : {},
          sort: ['startDate:asc'],
          pagination: { page, pageSize: EVENTS_PAGE_SIZE },
        },
      },
    }),

  bySlug: (slug: string) =>
    $api.queryOptions('get', '/events', {
      params: {
        query: {
          filters: { slug: { $eq: slug } },
          populate: eventPopulate,
          pagination: { page: 1, pageSize: 1 },
        },
      },
    }),
}

export const eventStatusColors: Record<string, string> = {
  upcoming: 'bg-green-100 text-green-800',
  ongoing: 'bg-blue-100 text-blue-800',
  past: 'bg-gray-100 text-gray-800',
  cancelled: 'bg-red-100 text-red-800',
}
