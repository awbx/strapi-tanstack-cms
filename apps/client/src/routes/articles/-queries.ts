/**
 * Article query factories and the list's URL state (`/articles`, `/articles/$articleSlug`).
 */
import { parseAsInteger, parseAsString } from 'nuqs'

import { $api } from '@/lib/api'
import { isStrapiNotFound, withLocaleFallback } from '@/lib/i18n/fallback'
import { inPreview } from '@/lib/preview/queries'
import type { PreviewState } from '@/lib/preview/preview'
import { documentQueries } from '@/lib/strapi/documents'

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

/** What a card shows: cover, category, the byline (names, avatars) and the tags; no SEO metadata. */
const CARD_QUERY = {
  fields: ['title', 'slug', 'excerpt', 'readingTime', 'publishedAt'],
  populate: {
    coverImage: true,
    category: { fields: ['name', 'slug'] },
    authors: { fields: ['name', 'slug'], populate: { avatar: true } },
    tags: { fields: ['name', 'slug'] },
  },
  sort: ['publishedAt:desc'],
} as const

/** A page of cards, newest first, in `locale`, filtered by category, tag or author (their slug in that language). */
export interface ArticleCardsParams {
  page: number
  locale: string
  category?: string | null
  tag?: string | null
  author?: string | null
}

const cards = ({ page, locale, category, tag, author }: ArticleCardsParams) =>
  $api.queryOptions('get', '/articles', {
    params: {
      query: {
        ...CARD_QUERY,
        filters: {
          ...(category ? { category: { slug: { $eq: category } } } : {}),
          ...(tag ? { tags: { slug: { $eq: tag } } } : {}),
          ...(author ? { authors: { slug: { $eq: author } } } : {}),
        },
        locale,
        pagination: { page, pageSize: ARTICLES_PAGE_SIZE },
      },
    },
  })

export const articleQueries = {
  /** The articles list: cards, by category. */
  list: ({ page, category, locale }: ArticleListParams) => cards({ page, category, locale }),

  /** A tag's or an author's page: the cards of their articles. */
  cards,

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
