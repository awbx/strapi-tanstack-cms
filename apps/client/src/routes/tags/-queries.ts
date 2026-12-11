/**
 * Tag pages (`/tags/$tagSlug`): the tag in the page's language (the default
 * locale's when it has none there), and `?page=` for its articles.
 */
import { parseAsInteger } from 'nuqs'

import { $api } from '@/lib/api'
import { withLocaleFallback } from '@/lib/i18n/fallback'
import { documentQueries } from '@/lib/strapi/documents'

import type { Lang } from '../-queries'

/** A tag's unprefixed path from its slug. */
export const tagPath = (slug: string) => `/tags/${encodeURIComponent(slug)}`

/** `/tags/planning?page=2` */
export const tagSearch = {
  page: parseAsInteger.withDefault(1),
}

export const tagQueries = {
  bySlug: (slug: string, { locale, defaultLocale }: Lang) =>
    withLocaleFallback((l) => $api.queryOptions('get', '/tags', { params: { query: documentQueries.tag(slug, l) } }), locale, defaultLocale),
}
