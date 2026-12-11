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

/** The cookie's language from a `Cookie` header or `document.cookie`, if it is one of the site's. */
export function localeFromCookieHeader(header: string | null | undefined, config: LocaleConfig): string | null {
  const match = new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]*)`).exec(header ?? '')
  const value = match ? decodeURIComponent(match[1]!) : undefined
  return isLocaleCode(value, config) ? value : null
}

const readRememberedCookie = createIsomorphicFn()
  .server(async (config: LocaleConfig): Promise<string | null> => {
    const { getCookie } = await import('@tanstack/react-start/server')
    const value = getCookie(LOCALE_COOKIE)
    return isLocaleCode(value, config) ? value : null
  })
  .client(async (config: LocaleConfig): Promise<string | null> => localeFromCookieHeader(document.cookie, config))

/** The language of the last localized page shown in this browser tab (client navigations). */
let lastPageLocale: string | null = null

/**
 * The language of a page outside the localized routes (auth, account,
 * requests, a 404): the one the visitor was reading. A link from `/fr/...`
 * keeps French (and writes the `cms_locale` cookie, so a reload, an OAuth
 * round trip or a magic link stays in it); a page loaded directly reads the
 * cookie; else the default locale. Server and browser read the same cookie,
 * so the render hydrates without a mismatch.
 */
export async function unlocalizedPageLocale(config: LocaleConfig, { write = true }: { write?: boolean } = {}): Promise<string> {
  const remembered = await readRememberedCookie(config)
  if (typeof document !== 'undefined' && lastPageLocale && isLocaleCode(lastPageLocale, config)) {
    if (write && remembered !== lastPageLocale) writeLocaleCookie(lastPageLocale)
    return lastPageLocale
  }
  return remembered ?? config.defaultLocale
}

/** Called for every localized page shown (root layout effect): what `unlocalizedPageLocale` carries over. */
export function rememberPageLocale(locale: string) {
  if (typeof document !== 'undefined') lastPageLocale = locale
}

/** Remembers the visitor's choice for a year. */
export function writeLocaleCookie(locale: string) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(locale)}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secure}`
}
