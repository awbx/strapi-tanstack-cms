/**
 * Query factories shared by the root layout and the page routes (`/`, `/$slug`).
 * Loaders `ensureQueryData` them; components read the same keys with
 * `useSuspenseQuery`, so SSR data is reused on hydration.
 */
import { globalPopulate, pagePopulate } from '@cms/strapi-client/presets'

import { $api } from '@/lib/api'

export { navigationQueries } from '@/lib/strapi/navigation'

export const globalQueries = {
  /** The global single type: site metadata, favicon, navbar, footer, banner. */
  settings: () => $api.queryOptions('get', '/global', { params: { query: { populate: globalPopulate } } }),
}

/** The home page's slug in Strapi (seeded as the empty string). */
export const HOME_SLUG = ''

export const pageQueries = {
  bySlug: (slug: string) =>
    $api.queryOptions('get', '/pages', {
      params: {
        query: {
          filters: { slug: { $eq: slug } },
          populate: pagePopulate,
          pagination: { page: 1, pageSize: 1 },
        },
      },
    }),
}

export const categoryQueries = {
  /** Category names and slugs, for the list filters. */
  list: () =>
    $api.queryOptions('get', '/categories', {
      params: { query: { fields: ['name', 'slug'], sort: ['name:asc'], pagination: { page: 1, pageSize: 100 } } },
    }),
}
