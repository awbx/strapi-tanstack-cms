/**
 * The language part of a detail route's loader: the URL of each language
 * version of its document (the switch, hreflang), and the way to the right
 * version when the URL names another language's slug.
 */
import { redirect } from '@tanstack/react-router'

import { documentAlternates, pathAlternates, type LocaleConfig, type LocalizedDocument } from './locales'
import { pageLanguages, type PageLanguages } from './seo'

/** The root route's language context (its beforeLoad). */
export interface LangContext {
  locale: string
  localeConfig: LocaleConfig
  siteOrigin: string
}

/**
 * A detail route's document in the page's language. When the visitor's
 * language has a version under another slug (`/fr/articles/<english slug>`,
 * an old link), redirects to it; when it has none, the default locale's
 * version is shown (fallback) and is the page's canonical.
 */
export function localizedDocument(document: LocalizedDocument, toPath: (slug: string) => string, context: LangContext): PageLanguages {
  const alternates = documentAlternates(document, toPath, context.localeConfig)
  if (document.locale !== context.locale && alternates[context.locale]) {
    throw redirect({ href: alternates[context.locale]!, replace: true })
  }
  return pageLanguages(alternates, context)
}

/** A page that is the same in every language (the lists): its path in each. */
export function sharedPage(path: string, context: LangContext): PageLanguages {
  return { links: pageLanguages(pathAlternates(path, context.localeConfig), context).links }
}
