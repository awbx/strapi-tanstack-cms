/**
 * The Strapi queries of the detail routes (`/`, `/$slug`, `/articles/$slug`,
 * `/events/$slug`). Shared by their query factories and by the preview's
 * server-side fetch, so a draft is loaded exactly like its published page.
 */
import { articlePopulate, eventPopulate, pagePopulate } from '@cms/strapi-client/presets'

const bySlug = (slug: string) => ({
  filters: { slug: { $eq: slug } },
  pagination: { page: 1, pageSize: 1 },
})

export const documentQueries = {
  page: (slug: string) => ({ ...bySlug(slug), populate: pagePopulate }),
  article: (slug: string) => ({ ...bySlug(slug), populate: articlePopulate }),
  event: (slug: string) => ({ ...bySlug(slug), populate: eventPopulate }),
}
