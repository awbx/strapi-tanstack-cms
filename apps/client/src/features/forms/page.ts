/**
 * What the form's standalone page (`/forms/<slug>`, `/fr/forms/<slug>`)
 * and its embed (`/forms/<slug>/embed`) share: the loader (the form in the
 * page's language; 404, sign-in redirect, private headers) and the head.
 *
 * - Unknown slug, draft form, unlisted form without its token: 404 (an
 *   unlisted form is never revealed).
 * - Signed-in only and no session: the sign-in page, back here afterwards.
 * - Unlisted and signed-in forms: `Cache-Control: private, no-store` and
 *   `X-Robots-Tag: noindex` (never in a shared cache nor a search engine);
 *   the page cache also never stores a `?token=` URL (lib/cache/page-cache).
 * - A page whose URL carries the secret `?token=`: `Referrer-Policy:
 *   no-referrer` (header and meta tag), so the link never leaks to the
 *   sites the page links to or loads from.
 * - Closed, full, not open yet: the page renders (200) with the form's
 *   closed message instead of the fields (renderer.tsx).
 */
import { FORMS_FEATURES } from '@cms/shared'
import type { QueryClient } from '@tanstack/react-query'
import { notFound, redirect } from '@tanstack/react-router'
import { createIsomorphicFn } from '@tanstack/react-start'

import { localizeHref, type LocaleConfig } from '@/lib/i18n/locales'
import { pageLanguages, type PageLanguages } from '@/lib/i18n/seo'
import type { LangContext } from '@/lib/i18n/routing'

import { FormApiError, formQueries, type SiteForm } from './api'

/** The unprefixed path of a form's page (`/forms/quote-request`). */
export const formPath = (slug: string) => `/forms/${slug}`

/** The unprefixed path of a form's embed (`/forms/quote-request/embed`). */
export const formEmbedPath = (slug: string) => `/forms/${slug}/embed`

/** `?token=` of an unlisted form's link: kept as is, anything else dropped. */
export function formSearch(search: Record<string, unknown>): { token?: string } {
  const token = search.token
  return typeof token === 'string' && token.length > 0 && token.length <= 100 ? { token } : {}
}

/** The headers of a page for one visitor; with the secret token in its URL, no referrer either. */
export function privateHeaders(withToken: boolean): Record<string, string> {
  return {
    'cache-control': 'private, no-store',
    'x-robots-tag': 'noindex',
    ...(withToken && { 'referrer-policy': 'no-referrer' }),
  }
}

/** The meta tags of a page whose URL carries the secret token (client-side navigations have no response headers). */
export const tokenMeta = (withToken: boolean): Array<{ name: string; content: string }> => (withToken ? [{ name: 'referrer', content: 'no-referrer' }] : [])

/** This response is for one visitor: never stored by a cache, never indexed (`withToken`: never sent as a referrer). */
export const markPrivate = createIsomorphicFn()
  .server(async (withToken: boolean) => {
    const { setResponseHeader } = await import('@tanstack/react-start/server')
    for (const [name, value] of Object.entries(privateHeaders(withToken))) setResponseHeader(name, value)
  })
  .client(async (_withToken: boolean) => undefined)

/** Whether a form is personal: unlisted (a secret link) or for signed-in users. */
export const isPrivateForm = (site: Pick<SiteForm, 'access' | 'noindex'>) => site.access !== 'public' || site.noindex

/** The language versions of a public form's page: the locales it is written in that the site has. */
export function formLanguages(site: Pick<SiteForm, 'slug' | 'locales' | 'access'>, toPath: (slug: string) => string, context: LangContext): PageLanguages {
  if (site.access !== 'public') return { links: [] }
  const config: LocaleConfig = context.localeConfig
  const alternates: Record<string, string> = {}
  for (const code of site.locales) {
    if (config.locales.some((locale) => locale.code === code)) alternates[code] = localizeHref(toPath(site.slug), code, config)
  }
  return pageLanguages(alternates, context)
}

export interface FormLoaderContext extends LangContext {
  queryClient: QueryClient
  session?: { user?: unknown } | null
}

/**
 * The form for the page's language, in the query cache. Throws the route's
 * 404, or the sign-in redirect (`nextUrl`: this page) for a signed-in-only
 * form without a session.
 */
export async function loadForm(context: FormLoaderContext, slug: string, token: string | undefined, here: string): Promise<SiteForm> {
  if (!FORMS_FEATURES.enabled) throw notFound()
  let site: SiteForm
  try {
    site = await context.queryClient.ensureQueryData(formQueries.bySlug(slug, context.locale, token))
  } catch (error) {
    if (error instanceof FormApiError && error.code === 'AUTH_REQUIRED') {
      await markPrivate(Boolean(token))
      throw redirect({ to: '/auth/sign-in', search: { nextUrl: here } })
    }
    if (error instanceof FormApiError && (error.code === 'NOT_FOUND' || error.status === 404 || error.status === 400)) throw notFound()
    throw error
  }
  if (isPrivateForm(site) || token) await markPrivate(Boolean(token))
  return site
}
