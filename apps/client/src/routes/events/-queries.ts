/**
 * Event query factories and the list's URL state (`/events`, `/events/$eventSlug`).
 */
import { parseAsInteger, parseAsString } from 'nuqs'

import { $api } from '@/lib/api'
import { inPreview } from '@/lib/preview/queries'
import type { PreviewState } from '@/lib/preview/preview'
import { documentQueries } from '@/lib/strapi/documents'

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

  /** In preview mode (`preview`), the draft or published version in the editor's locale. */
  bySlug: (slug: string, preview: PreviewState | null = null) =>
    inPreview($api.queryOptions('get', '/events', { params: { query: documentQueries.event(slug) } }), 'event', slug, preview),
}

export const eventStatusColors: Record<string, string> = {
  upcoming: 'bg-green-100 text-green-800',
  ongoing: 'bg-blue-100 text-blue-800',
  past: 'bg-gray-100 text-gray-800',
  cancelled: 'bg-red-100 text-red-800',
}
