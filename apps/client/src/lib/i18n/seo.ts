/**
 * Language SEO of a page: `hreflang` alternates for each of its language
 * versions plus `x-default` (the default locale's), and its canonical URL.
 * A page shown in the default locale's version because it has none in the
 * visitor's (fallback) is canonical to that version.
 */
import { createIsomorphicFn } from '@tanstack/react-start'

import type { LocaleConfig } from './locales'

export interface LinkDescriptor {
  rel: string
  href: string
  hrefLang?: string
}

/** What a route's loader returns for the switch and the `<head>`: the URL of each language version. */
export interface PageLanguages {
  /**
   * Language → site path, for a document (only the languages it exists in):
   * where the switch goes. Absent for pages that are the same in every
   * language: the switch keeps their path and query.
   */
  alternates?: Record<string, string>
  /** Head links, absolute. */
  links: LinkDescriptor[]
}

export function languageLinks(
  alternates: Record<string, string>,
  { locale, config, origin }: { locale: string; config: LocaleConfig; origin: string },
): LinkDescriptor[] {
  const absolute = (path: string) => `${origin}${path}`
  const links: LinkDescriptor[] = []
  const canonical = alternates[locale] ?? alternates[config.defaultLocale]
  if (canonical) links.push({ rel: 'canonical', href: absolute(canonical) })
  const codes = Object.keys(alternates)
  // One language only: nothing to point to.
  if (codes.length > 1) {
    for (const code of codes) links.push({ rel: 'alternate', hrefLang: code, href: absolute(alternates[code]!) })
    const fallback = alternates[config.defaultLocale]
    if (fallback) links.push({ rel: 'alternate', hrefLang: 'x-default', href: absolute(fallback) })
  }
  return links
}

export function pageLanguages(
  alternates: Record<string, string>,
  context: { locale: string; localeConfig: LocaleConfig; siteOrigin: string },
): PageLanguages {
  return { alternates, links: languageLinks(alternates, { locale: context.locale, config: context.localeConfig, origin: context.siteOrigin }) }
}

/**
 * The site's public origin, for absolute URLs: SITE_URL when set, else the
 * request's (behind a proxy, its X-Forwarded-Proto/Host).
 */
export const readSiteOrigin = createIsomorphicFn()
  .server(async (): Promise<string> => {
    if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, '')
    const { getRequestHeader, getRequestUrl } = await import('@tanstack/react-start/server')
    const url = getRequestUrl()
    const proto = getRequestHeader('x-forwarded-proto')?.split(',')[0]?.trim()
    const host = getRequestHeader('x-forwarded-host')?.split(',')[0]?.trim()
    return `${proto || url.protocol.replace(/:$/, '')}://${host || url.host}`
  })
  .client(async (): Promise<string> => window.location.origin)
