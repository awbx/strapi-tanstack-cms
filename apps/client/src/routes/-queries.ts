/**
 * Query factories shared by the root layout and the page routes (`/`, `/$slug`).
 * Loaders `ensureQueryData` them; components read the same keys with
 * `useSuspenseQuery`, so SSR data is reused on hydration.
 */
import { globalPopulate } from '@cms/strapi-client/presets'

import { $api } from '@/lib/api'
import { inPreview } from '@/lib/preview/queries'
import type { PreviewState } from '@/lib/preview/preview'
import { documentQueries } from '@/lib/strapi/documents'

export { navigationQueries } from '@/lib/strapi/navigation'

export const globalQueries = {
  /** The global single type: site metadata, favicon, navbar, footer, banner. */
  settings: () => $api.queryOptions('get', '/global', { params: { query: { populate: globalPopulate } } }),
}

/** The home page's slug in Strapi (seeded as the empty string). */
export const HOME_SLUG = ''

export const pageQueries = {
  /** In preview mode (`preview`), the draft or published version in the editor's locale. */
  bySlug: (slug: string, preview: PreviewState | null = null) =>
    inPreview($api.queryOptions('get', '/pages', { params: { query: documentQueries.page(slug) } }), 'page', slug, preview),
}

export const categoryQueries = {
  /** Category names and slugs, for the list filters. */
  list: () =>
    $api.queryOptions('get', '/categories', {
      params: { query: { fields: ['name', 'slug'], sort: ['name:asc'], pagination: { page: 1, pageSize: 100 } } },
    }),
}
