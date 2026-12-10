/**
 * Menus from strapi-plugin-navigation: `GET /api/navigation/render/:slug?type=TREE`.
 *
 * The plugin's OpenAPI entry has no path parameter and no 200 response, so
 * neither `$api` nor `fetchClient` can type it; `NavigationItem` is the part
 * of the plugin's TREE response the layout reads. The request still goes
 * through `fetchClient` (BFF in the browser, internal URL on the server).
 *
 * Public access: Strapi admin → Settings → Users & Permissions → Roles →
 * Public → Navigation → render.
 */
import { queryOptions } from '@tanstack/react-query'

import { fetchClient } from '@/lib/api'

export interface NavigationItem {
  id: number
  title: string
  type: 'INTERNAL' | 'EXTERNAL' | 'WRAPPER'
  path: string
  external?: boolean
  menuAttached?: boolean
  order?: number
  items?: NavigationItem[]
}

type UntypedGet = (path: string, init: { params: { path: Record<string, string>; query: Record<string, string> } }) => Promise<{ data?: unknown }>

async function fetchNavigation(slug: string, locale: string): Promise<NavigationItem[]> {
  try {
    const get = fetchClient.GET as unknown as UntypedGet
    const { data } = await get('/navigation/render/{idOrSlug}', {
      params: { path: { idOrSlug: slug }, query: { type: 'TREE', locale } },
    })
    return Array.isArray(data) ? (data as NavigationItem[]) : []
  } catch {
    // A missing menu or permission leaves the layout without that menu.
    return []
  }
}

export const navigationQueries = {
  /** The menu's version in `locale` (one navigation per locale in the plugin). Item paths are unprefixed: the layout localizes them. */
  menu: (slug: 'main-nav' | 'footer-nav', locale: string, defaultLocale: string = locale) =>
    queryOptions({
      queryKey: ['navigation', slug, locale, defaultLocale] as const,
      queryFn: async () => {
        const items = await fetchNavigation(slug, locale)
        // No menu in that language yet: the default locale's.
        return items.length || locale === defaultLocale ? items : fetchNavigation(slug, defaultLocale)
      },
    }),
}
