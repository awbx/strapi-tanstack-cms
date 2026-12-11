/**
 * A tag's page: its articles, newest first, `?page=` (nuqs). The tag in the
 * page's language (its slug is translated; another language's slug
 * redirects), else the default locale's with a notice; the articles are in
 * the served tag's language.
 */
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { createSerializer, useQueryStates } from 'nuqs'
import { useDeferredValue } from 'react'

import { ArticleGrid } from '@/components/content/article-grid'
import { BackLink } from '@/components/content/back-link'
import { FallbackNotice, useContentLang } from '@/components/i18n/fallback-notice'
import { ContentContainer } from '@/components/layout/content-container'
import { NotFoundPage } from '@/components/status/error-page'
import { localizeHref } from '@/lib/i18n/locales'
import { useLocale, useLocalizeHref } from '@/lib/i18n/queries'
import { localizedDocument } from '@/lib/i18n/routing'
import { searchValidator } from '@/lib/search'
import { breadcrumbJsonLd, collectionPageJsonLd, jsonLd } from '@/lib/utils/json-ld'
import { seoHead } from '@/lib/utils/meta'

import { langOf } from '../-page'
import { homeCrumb, loadSeoSite } from '../-seo'
import { articleCardQueries } from '@/lib/strapi/article-cards'
import { articlePath } from '../articles/-queries'
import { tagPath, tagQueries, tagSearch } from '../tags/-queries'

const serialize = createSerializer(tagSearch)
const validate = searchValidator(tagSearch)

export const Route = createFileRoute('/{-$locale}/tags/$tagSlug')({
  validateSearch: (search: Record<string, unknown>) => validate(search),
  loaderDeps: ({ search }) => ({ page: search.page ?? tagSearch.page.defaultValue }),
  loader: async ({ context, params, deps }) => {
    const tag = (await context.queryClient.ensureQueryData(tagQueries.bySlug(params.tagSlug, langOf(context)))).data[0]
    if (!tag?.slug) throw notFound()
    const languages = localizedDocument(tag, tagPath, context)
    const locale = tag.locale ?? context.locale
    const [site, articles] = await Promise.all([
      loadSeoSite(context),
      context.queryClient.ensureQueryData(articleCardQueries.byTagOrAuthor({ page: deps.page, locale, tag: tag.slug })),
    ])
    return {
      tag: { name: tag.name, description: tag.description, locale },
      // The listed articles, for the structured data.
      items: articles.data.map((article) => ({ name: article.title, path: localizeHref(articlePath(article.slug ?? ''), locale, context.localeConfig) })),
      site,
      listPath: localizeHref('/articles', context.locale, context.localeConfig),
      ...languages,
    }
  },
  head: ({ loaderData, match }) => {
    const t = translatorOf(match.context)
    if (!loaderData) return { meta: [{ title: 'Tag Not Found' }] }
    const { tag, items, site, links, alternates, listPath } = loaderData
    return seoHead({
      title: tag.name,
      description: tag.description || `Articles about ${tag.name}.`,
      languages: { links },
      site,
      jsonLd: (url) => [
        jsonLd(collectionPageJsonLd({ name: tag.name, description: tag.description, locale: tag.locale, items }, { url, site })),
        jsonLd(
          breadcrumbJsonLd(
            [homeCrumb(site, t), { name: t('articles.title'), path: listPath }, { name: tag.name, path: alternates?.[site.locale] ?? url }],
            site.origin,
          ),
        ),
      ],
    })
  },
  component: TagPage,
  notFoundComponent: () => (
    <TagNotFound />
  ),
})

function TagPage() {
  const t = useT()
  const { tagSlug } = Route.useParams()
  const { locale, config } = useLocale()
  const localize = useLocalizeHref()
  const [{ page }, setSearch] = useQueryStates(tagSearch, { history: 'push' })
  const deferredPage = useDeferredValue(page)
  const tag = useSuspenseQuery(tagQueries.bySlug(tagSlug, { locale, defaultLocale: config.defaultLocale })).data.data[0]
  const lang = useContentLang(tag)
  const { data: articles, meta } = useSuspenseQuery(
    articleCardQueries.byTagOrAuthor({ page: deferredPage, locale: tag?.locale ?? locale, tag: tag?.slug ?? tagSlug }),
  ).data
  if (!tag) return null
  const total = meta.pagination.total

  return (
    <>
      <FallbackNotice document={tag} kind="tag" />
      <ContentContainer className="py-16 sm:py-24">
        <BackLink to="/{-$locale}/articles">{t('articles.all')}</BackLink>
        <header lang={lang} className="mt-10 max-w-3xl">
          <p className="text-sm font-semibold tracking-wide text-primary uppercase">{t('taxonomy.tag')}</p>
          <h1 className="mt-3 text-5xl leading-[1.05] font-semibold sm:text-6xl lg:text-7xl">
            <span aria-hidden className="text-primary">
              #
            </span>
            {tag.name}
          </h1>
          {tag.description && <p className="mt-5 max-w-xl text-pretty text-lg text-muted-foreground sm:text-xl">{tag.description}</p>}
          <p className="mt-4 text-sm text-muted-foreground">{t('taxonomy.articleCount', { count: total })}</p>
        </header>
        <div lang={lang} className="mt-12 border-t pt-12 sm:mt-16">
          <ArticleGrid
            articles={articles}
            page={deferredPage}
            pageCount={meta.pagination.pageCount}
            stale={page !== deferredPage}
            hrefFor={(p) => localize(serialize(tagPath(tagSlug), { page: p }))}
            onSelect={(p) => void setSearch({ page: p }, { scroll: true })}
            empty={{ title: `No articles about ${tag.name} yet`, description: 'Articles with this tag appear here as soon as they are published.' }}
          />
        </div>
      </ContentContainer>
    </>
  )
}

function TagNotFound() {
  const t = useT()
  return (
    <NotFoundPage
      title={t('taxonomy.tagNotFound')}
      description={t('taxonomy.tagNotFoundText')}
      back={{ to: '/{-$locale}/articles', label: t('articles.all') }}
    />
  )
}
