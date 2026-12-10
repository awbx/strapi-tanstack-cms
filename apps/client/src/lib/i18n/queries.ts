/**
 * The site's languages in the app: one query (the root `beforeLoad`), read
 * by the server from Strapi (cached there, locales.server.ts) and sent with
 * the page.
 */
import { queryOptions } from '@tanstack/react-query'
import { createContext, useContext } from 'react'
import { useRouteContext } from '@tanstack/react-router'
import { createIsomorphicFn, createServerFn } from '@tanstack/react-start'

import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, isLocaleCode, localizeHref, type LocaleConfig } from './locales'

const getLocales = createServerFn({ method: 'GET' }).handler(async (): Promise<LocaleConfig> => {
  const { loadLocaleConfig } = await import('./locales.server')
  return loadLocaleConfig()
})

export const localeQueries = {
  /** Long-lived: a locale added in Strapi shows up at the next page load (server cache: minutes). */
  config: () =>
    queryOptions({
      queryKey: ['i18n', 'locales'] as const,
      queryFn: () => getLocales(),
      staleTime: 30 * 60 * 1000,
      gcTime: Infinity,
    }),
}

/** The page's language and the site's languages (root route context). */
export function useLocale(): { locale: string; config: LocaleConfig } {
  return useRouteContext({ from: '__root__', select: (c) => ({ locale: c.locale, config: c.localeConfig }) })
}

/**
 * `localizeHref` in the page's language (provided by the root layout): CMS,
 * menu and rich-text paths keep the language prefix. Outside the layout (unit
 * tests), paths are left as they are.
 */
export const LocalizeHrefContext = createContext<(href: string) => string>((href) => href)

export function useLocalizeHref() {
  return useContext(LocalizeHrefContext)
}

/** The provider's value for a page in `locale`. */
export function localizerFor(locale: string, config: LocaleConfig) {
  return (href: string) => localizeHref(href, locale, config)
}

/** The language the visitor last chose in the switch (cookie), if it is one of the site's. */
export const readLocaleCookie = createIsomorphicFn()
  .server(async (config: LocaleConfig): Promise<string | null> => {
    const { getCookie } = await import('@tanstack/react-start/server')
    const value = getCookie(LOCALE_COOKIE)
    return isLocaleCode(value, config) ? value : null
  })
  // The browser never redirects on it (server only, see the root beforeLoad).
  .client(async (_config: LocaleConfig): Promise<string | null> => null)

/** Remembers the visitor's choice for a year. */
export function writeLocaleCookie(locale: string) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(locale)}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secure}`
}
