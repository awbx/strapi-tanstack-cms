/**
 * Article query factories and the list's URL state (`/articles`, `/articles/$articleSlug`).
 */
import { articlePopulate } from '@cms/strapi-client/presets'
import { parseAsInteger, parseAsString } from 'nuqs'

import { $api } from '@/lib/api'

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

  bySlug: (slug: string) =>
    $api.queryOptions('get', '/articles', {
      params: {
        query: {
          filters: { slug: { $eq: slug } },
          populate: articlePopulate,
          pagination: { page: 1, pageSize: 1 },
        },
      },
    }),
}
