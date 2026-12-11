/**
 * Article query factories and the list's URL state (`/articles`, `/articles/$articleSlug`).
 */
import { parseAsInteger, parseAsString } from 'nuqs'

import { $api } from '@/lib/api'
import { isStrapiNotFound, withLocaleFallback } from '@/lib/i18n/fallback'
import { inPreview } from '@/lib/preview/queries'
import type { PreviewState } from '@/lib/preview/preview'
import { documentQueries } from '@/lib/strapi/documents'

import { BYLINE_AND_TAGS } from '@/lib/strapi/article-cards'

import type { Lang } from '../-queries'

export const ARTICLES_PAGE_SIZE = 12

/** Cards under an article. */
export const RELATED_ARTICLES_LIMIT = 3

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
  /** Cards: cover, category, byline and tags, no SEO metadata. */
  list: ({ page, category, locale }: ArticleListParams) =>
    $api.queryOptions('get', '/articles', {
      params: {
        query: {
          fields: ['title', 'slug', 'excerpt', 'readingTime', 'publishedAt'],
          populate: { coverImage: true, category: { fields: ['name', 'slug'] }, ...BYLINE_AND_TAGS },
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

  /**
   * The articles to read next (Strapi orders them: the editor's picks, those sharing a tag, the
   * same category's, the newest), published ones in `locale`: the served
   * version's language, so the default locale's on a fallback page. An
   * article with no published version there (a draft in preview) has none.
   */
  related: (slug: string, locale: string) => {
    const options = $api.queryOptions('get', '/articles/{slug}/related', {
      params: { path: { slug }, query: { locale, limit: RELATED_ARTICLES_LIMIT } },
    })
    const queryFn: typeof options.queryFn = async (context) => {
      try {
        return await options.queryFn(context)
      } catch (error) {
        if (isStrapiNotFound(error)) return { data: [] }
        throw error
      }
    }
    return { ...options, queryFn }
  },
}
