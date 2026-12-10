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
const { relatedArticles: _related, ...articleDocumentPopulate } = articlePopulate

/** A page as the page routes load it (lib/strapi/types `Page`). */
export const pageDocumentPopulate = { ...pagePopulate, ...localizations }

export const documentQueries = {
  page: (slug: string, locale?: string) => ({ ...bySlug(slug, locale), populate: pageDocumentPopulate }),
  article: (slug: string, locale?: string) => ({ ...bySlug(slug, locale), populate: { ...articleDocumentPopulate, ...localizations } }),
  event: (slug: string, locale?: string) => ({ ...bySlug(slug, locale), populate: { ...eventPopulate, ...localizations } }),
}
