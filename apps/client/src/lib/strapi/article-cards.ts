/**
 * Article cards beyond the articles list: the byline and tag chips every card
 * shows, and the cards of a tag's or an author's page (`/tags/$tagSlug`,
 * `/authors/$authorSlug`). Kept out of routes/articles/-queries.ts, which `cms-sync scaffold`
 * can regenerate.
 */
import { $api } from '@/lib/api'

/** Cards per page on a tag's or an author's page (like the articles list). */
export const CARDS_PAGE_SIZE = 12

/** The byline (names, avatars) and the tag chips on a card, next to its cover and category. */
export const BYLINE_AND_TAGS = {
  authors: { fields: ['name', 'slug'], populate: { avatar: true } },
  tags: { fields: ['name', 'slug'] },
} as const

/** A tag's or an author's articles: their slug in the page's language. */
export interface ArticleCardsParams {
  page: number
  locale: string
  tag?: string | null
  author?: string | null
}

export const articleCardQueries = {
  /** The same cards as the articles list, newest first, filtered by the tag's or the author's slug. */
  byTagOrAuthor: ({ page, locale, tag, author }: ArticleCardsParams) =>
    $api.queryOptions('get', '/articles', {
      params: {
        query: {
          fields: ['title', 'slug', 'excerpt', 'readingTime', 'publishedAt'],
          populate: { coverImage: true, category: { fields: ['name', 'slug'] }, ...BYLINE_AND_TAGS },
          filters: { ...(tag ? { tags: { slug: { $eq: tag } } } : {}), ...(author ? { authors: { slug: { $eq: author } } } : {}) },
          sort: ['publishedAt:desc'],
          locale,
          pagination: { page, pageSize: CARDS_PAGE_SIZE },
        },
      },
    }),
}
