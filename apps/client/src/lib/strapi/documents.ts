/**
 * The Strapi queries of the detail routes (`/`, `/$slug`, `/articles/$slug`,
 * `/events/$slug`, each also under a language prefix). Shared by their query
 * factories and by the preview's server-side fetch, so a draft is loaded
 * exactly like its published page.
 *
 * Each document comes with its other language versions (`localizations`:
 * slug and locale), for the language switch and the hreflang links.
 */
import { articlePopulate, eventPopulate, pagePopulate } from '@cms/strapi-client/presets'

const bySlug = (slug: string, locale: string | undefined) => ({
  filters: { slug: { $eq: slug } },
  pagination: { page: 1, pageSize: 1 },
  ...(locale ? { locale } : {}),
})

const localizations = { localizations: { fields: ['slug', 'locale'] } } as const

// The editor's picks are read through GET /api/articles/:slug/related (with
// the automatic ones), not with the article.
const { relatedArticles: _related, ...articlePresetPopulate } = articlePopulate

/**
 * An article with its byline and author box (name, role, bio, avatar, links:
 * the preset's `authors: true` has no media or components) and its tags.
 */
export const articleDocumentPopulate = {
  ...articlePresetPopulate,
  authors: { fields: ['name', 'slug', 'role', 'bio'], populate: { avatar: true, socialLinks: true } },
  tags: { fields: ['name', 'slug'] },
} as const

/** A page as the page routes load it (lib/strapi/types `Page`). */
export const pageDocumentPopulate = { ...pagePopulate, ...localizations }

export const documentQueries = {
  page: (slug: string, locale?: string) => ({ ...bySlug(slug, locale), populate: pageDocumentPopulate }),
  article: (slug: string, locale?: string) => ({ ...bySlug(slug, locale), populate: { ...articleDocumentPopulate, ...localizations } }),
  event: (slug: string, locale?: string) => ({ ...bySlug(slug, locale), populate: { ...eventPopulate, ...localizations } }),
  /** A tag's page header (its articles are a separate, paginated query). */
  tag: (slug: string, locale?: string) => ({ ...bySlug(slug, locale), fields: ['name', 'slug', 'description', 'locale', 'updatedAt'] as const, populate: { ...localizations } }),
  /** An author's page header: the profile (its articles are a separate, paginated query). */
  author: (slug: string, locale?: string) => ({
    ...bySlug(slug, locale),
    fields: ['name', 'slug', 'role', 'bio', 'locale', 'updatedAt'] as const,
    populate: { avatar: true, socialLinks: true, ...localizations } as const,
  }),
}
