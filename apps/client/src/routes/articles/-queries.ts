/**
 * Article query factories and the list's URL state (`/articles`, `/articles/$articleSlug`).
 */
import { parseAsInteger, parseAsString } from 'nuqs'

import { $api } from '@/lib/api'
import { withLocaleFallback } from '@/lib/i18n/fallback'
import { inPreview } from '@/lib/preview/queries'
import type { PreviewState } from '@/lib/preview/preview'
import { documentQueries } from '@/lib/strapi/documents'

import type { Lang } from '../-queries'

export const ARTICLES_PAGE_SIZE = 12

/** `/articles?page=2&category=news` */
export const articlesSearch = {
  page: parseAsInteger.withDefault(1),
  category: parseAsString,
}

export interface ArticleListParams {
  page: number
  category: string | null
  /** The page's language: the list shows the articles that have a version in it. */
  locale: string
}

/** An article's unprefixed path from its slug. */
export const articlePath = (slug: string) => `/articles/${encodeURIComponent(slug)}`

export const articleQueries = {
  /** Cards: cover, category name and slug, no SEO metadata. */
  list: ({ page, category, locale }: ArticleListParams) =>
    $api.queryOptions('get', '/articles', {
      params: {
        query: {
          fields: ['title', 'slug', 'excerpt', 'author', 'readingTime', 'publishedAt'],
          populate: { coverImage: true, category: { fields: ['name', 'slug'] } },
          filters: category ? { category: { slug: { $eq: category } } } : {},
          sort: ['publishedAt:desc'],
          locale,
          pagination: { page, pageSize: ARTICLES_PAGE_SIZE },
        },
      },
    }),

  /** In preview mode (`preview`), the draft or published version; the default locale's when it has none in `locale`. */
  bySlug: (slug: string, { locale, defaultLocale }: Lang, preview: PreviewState | null = null) =>
    withLocaleFallback(
      (l) => inPreview($api.queryOptions('get', '/articles', { params: { query: documentQueries.article(slug, l) } }), 'article', slug, l, preview),
      locale,
      defaultLocale,
    ),
}
