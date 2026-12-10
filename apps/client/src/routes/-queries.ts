/**
 * Query factories shared by the root layout and the page routes (`/`, `/$slug`).
 * Loaders `ensureQueryData` them; components read the same keys with
 * `useSuspenseQuery`, so SSR data is reused on hydration.
 *
 * Every content query is in a language (`locale`, the page's: root route
 * context). Detail queries fall back to the default locale's version when the
 * document has none in it (lib/i18n/fallback.ts).
 */
import { cookieConsentPopulate, globalPopulate } from '@cms/strapi-client/presets'

import { $api } from '@/lib/api'
import { withLocaleFallback } from '@/lib/i18n/fallback'
import { inPreview } from '@/lib/preview/queries'
import type { PreviewState } from '@/lib/preview/preview'
import { documentQueries } from '@/lib/strapi/documents'

export { navigationQueries } from '@/lib/strapi/navigation'

/** A query's language: the page's, and the default one to fall back to. */
export interface Lang {
  locale: string
  defaultLocale: string
}

export const globalQueries = {
  /** The global single type (site metadata, favicon, navbar, footer, banner), the default locale's when it has no version in `locale`. */
  settings: ({ locale, defaultLocale }: Lang) =>
    withLocaleFallback(
      (l) => $api.queryOptions('get', '/global', { params: { query: { populate: globalPopulate, locale: l } } }),
      locale,
      defaultLocale,
    ),
}

export const consentQueries = {
  /** The cookie banner's texts and policy version (Cookie consent single type), the default locale's when it has no version in `locale`. */
  settings: ({ locale, defaultLocale }: Lang) =>
    withLocaleFallback(
      (l) => $api.queryOptions('get', '/cookie-consent', { params: { query: { populate: cookieConsentPopulate, locale: l } } }),
      locale,
      defaultLocale,
    ),
}

/** The home page's slug in Strapi (seeded as the empty string). */
export const HOME_SLUG = ''

export const pageQueries = {
  /** In preview mode (`preview`), the draft or published version. */
  bySlug: (slug: string, { locale, defaultLocale }: Lang, preview: PreviewState | null = null) =>
    withLocaleFallback(
      (l) => inPreview($api.queryOptions('get', '/pages', { params: { query: documentQueries.page(slug, l) } }), 'page', slug, l, preview),
      locale,
      defaultLocale,
    ),
}

export const categoryQueries = {
  /** Category names and slugs, for the list filters. */
  list: (locale: string) =>
    $api.queryOptions('get', '/categories', {
      params: { query: { fields: ['name', 'slug'], sort: ['name:asc'], pagination: { page: 1, pageSize: 100 }, locale } },
    }),
}
