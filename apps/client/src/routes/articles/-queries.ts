/**
 * Article query factories and the list's URL state (`/articles`, `/articles/$articleSlug`).
 */
import { parseAsInteger, parseAsString } from 'nuqs'

import { $api } from '@/lib/api'
import { inPreview } from '@/lib/preview/queries'
import type { PreviewState } from '@/lib/preview/preview'
import { documentQueries } from '@/lib/strapi/documents'

export const ARTICLES_PAGE_SIZE = 12

/** `/articles?page=2&category=news` */
export const articlesSearch = {
  page: parseAsInteger.withDefault(1),
  category: parseAsString,
}

export interface ArticleListParams {
  page: number
  category: string | null
}

export const articleQueries = {
  /** Cards: cover, category name and slug, no SEO metadata. */
  list: ({ page, category }: ArticleListParams) =>
    $api.queryOptions('get', '/articles', {
      params: {
        query: {
          fields: ['title', 'slug', 'excerpt', 'author', 'readingTime', 'publishedAt'],
          populate: { coverImage: true, category: { fields: ['name', 'slug'] } },
          filters: category ? { category: { slug: { $eq: category } } } : {},
          sort: ['publishedAt:desc'],
          pagination: { page, pageSize: ARTICLES_PAGE_SIZE },
        },
      },
    }),

  /** In preview mode (`preview`), the draft or published version in the editor's locale. */
  bySlug: (slug: string, preview: PreviewState | null = null) =>
    inPreview($api.queryOptions('get', '/articles', { params: { query: documentQueries.article(slug) } }), 'article', slug, preview),
}
