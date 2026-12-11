/**
 * Author pages (`/authors/$authorSlug`): the author's profile in the page's
 * language (the default locale's when it has none there), and `?page=` for
 * their articles.
 */
import { parseAsInteger } from 'nuqs'

import { $api } from '@/lib/api'
import { withLocaleFallback } from '@/lib/i18n/fallback'
import { documentQueries } from '@/lib/strapi/documents'

import type { Lang } from '../-queries'

/** An author's unprefixed path from their slug. */
export const authorPath = (slug: string) => `/authors/${encodeURIComponent(slug)}`

/** `/authors/maya-okafor?page=2` */
export const authorSearch = {
  page: parseAsInteger.withDefault(1),
}

export const authorQueries = {
  bySlug: (slug: string, { locale, defaultLocale }: Lang) =>
    withLocaleFallback((l) => $api.queryOptions('get', '/authors', { params: { query: documentQueries.author(slug, l) } }), locale, defaultLocale),
}
