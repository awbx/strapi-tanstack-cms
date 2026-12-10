/**
 * Event query factories and the list's URL state (`/events`, `/events/$eventSlug`).
 */
import { parseAsInteger, parseAsString } from 'nuqs'

import { $api } from '@/lib/api'
import { withLocaleFallback } from '@/lib/i18n/fallback'
import { inPreview } from '@/lib/preview/queries'
import type { PreviewState } from '@/lib/preview/preview'
import { documentQueries } from '@/lib/strapi/documents'

import type { Lang } from '../-queries'

export const EVENTS_PAGE_SIZE = 12

/** `/events?page=2&category=meetups` */
export const eventsSearch = {
  page: parseAsInteger.withDefault(1),
  category: parseAsString,
}

export interface EventListParams {
  page: number
  category: string | null
  /** The page's language: the list shows the events that have a version in it. */
  locale: string
}

/** An event's unprefixed path from its slug. */
export const eventPath = (slug: string) => `/events/${encodeURIComponent(slug)}`

export const eventQueries = {
  /** Cards: cover, category name and slug, dates and status; no SEO metadata. */
  list: ({ page, category, locale }: EventListParams) =>
    $api.queryOptions('get', '/events', {
      params: {
        query: {
          fields: ['title', 'slug', 'excerpt', 'startDate', 'location', 'eventStatus', 'isFeatured'],
          populate: { coverImage: true, category: { fields: ['name', 'slug'] } },
          filters: category ? { category: { slug: { $eq: category } } } : {},
          sort: ['startDate:asc'],
          locale,
          pagination: { page, pageSize: EVENTS_PAGE_SIZE },
        },
      },
    }),

  /** In preview mode (`preview`), the draft or published version; the default locale's when it has none in `locale`. */
  bySlug: (slug: string, { locale, defaultLocale }: Lang, preview: PreviewState | null = null) =>
    withLocaleFallback(
      (l) => inPreview($api.queryOptions('get', '/events', { params: { query: documentQueries.event(slug, l) } }), 'event', slug, l, preview),
      locale,
      defaultLocale,
    ),
}

export const eventStatusColors: Record<string, string> = {
  upcoming: 'bg-green-100 text-green-800',
  ongoing: 'bg-blue-100 text-blue-800',
  past: 'bg-gray-100 text-gray-800',
  cancelled: 'bg-red-100 text-red-800',
}
