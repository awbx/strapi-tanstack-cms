/**
 * What `/` and `/$slug` share: load a page by slug, its head, its body.
 */
import { useSuspenseQuery, type QueryClient } from '@tanstack/react-query'
import { notFound } from '@tanstack/react-router'

import { BlockManager } from '@/components/block-manager'
import { FallbackNotice, useContentLang } from '@/components/i18n/fallback-notice'
import { useLocale } from '@/lib/i18n/queries'
import { localizedDocument, type LangContext } from '@/lib/i18n/routing'
import { usePreview } from '@/lib/preview/queries'
import type { PreviewState } from '@/lib/preview/preview'
import { breadcrumbJsonLd, jsonLd } from '@/lib/utils/json-ld'
import { seoHead } from '@/lib/utils/meta'

import { pageQueries } from './-queries'
import { homeCrumb, loadSeoSite } from './-seo'
import { NotFoundPage } from '@/components/status/error-page'

/** A page's unprefixed path from its slug ('' is the home page). */
export const pagePath = (slug: string) => (slug ? `/${slug}` : '/')

/** Loader: the page into the cache, 404 when Strapi has none; returns what `head()` and the language switch need. */
export async function loadPage(queryClient: QueryClient, slug: string, context: LangContext & { preview: PreviewState | null }) {
  const { data } = await queryClient.ensureQueryData(pageQueries.bySlug(slug, langOf(context), context.preview))
  const page = data[0]
  if (!page) throw notFound()
  const languages = localizedDocument(page, pagePath, context)
  const site = await loadSeoSite({ ...context, queryClient })
  return { metadata: page.metadata, shortName: page.shortName, slug, site, ...languages }
}

export function langOf(context: LangContext) {
  return { locale: context.locale, defaultLocale: context.localeConfig.defaultLocale }
}

export function pageHead(loaderData: Awaited<ReturnType<typeof loadPage>> | undefined) {
  if (!loaderData) return { meta: [{ title: 'Page Not Found' }] }
  const { metadata, shortName, slug, site, links, alternates } = loaderData
  const title = shortName ?? 'Page'
  return seoHead({
    metadata,
    title,
    languages: { links },
    site,
    // The home page is the trail's root: no breadcrumbs.
    jsonLd: slug
      ? (url) => [jsonLd(breadcrumbJsonLd([homeCrumb(site), { name: title, path: alternates?.[site.locale] ?? url }], site.origin))]
      : undefined,
  })
}

export function PageContent({ slug }: { slug: string }) {
  const { locale, config } = useLocale()
  const page = useSuspenseQuery(pageQueries.bySlug(slug, { locale, defaultLocale: config.defaultLocale }, usePreview())).data.data[0]
  const lang = useContentLang(page)
  if (!page) return null

  const notice = <FallbackNotice document={page} kind="page" />

  if (page.contentSections.length === 0) {
    return (
      <>
        {notice}
        <div lang={lang} className="container mx-auto py-16 text-center">
          <h1 className="text-4xl font-bold mb-4">{page.shortName}</h1>
          <p className="text-gray-500">This page has no content yet.</p>
        </div>
      </>
    )
  }

  return (
    <>
      {notice}
      <div lang={lang}>
        <BlockManager sections={page.contentSections} />
      </div>
    </>
  )
}

export function PageNotFound() {
  return <NotFoundPage />
}
