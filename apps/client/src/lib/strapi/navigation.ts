/**
 * Fetches navigation items from strapi-plugin-navigation
 * Endpoint: GET /api/navigation/render/:idOrSlug?type=TREE&locale=en
 *
 * To enable public access: Strapi admin → Settings → Users & Permissions
 * → Roles → Public → Navigation → render → enable
 */

import type { NavigationItem } from './generated/types'

const STRAPI_URL = import.meta.env.VITE_STRAPI_URL ?? 'http://localhost:1337'

export async function fetchNavigation(
  slug: string,
  locale = 'en'
): Promise<NavigationItem[]> {
  try {
    const url = `${STRAPI_URL}/api/navigation/render/${slug}?type=TREE&locale=${locale}`
    const response = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
    })
    if (!response.ok) return []
    const data = await response.json()
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}
