/**
 * An author's page: the profile (photo, role, bio, links) and their
 * articles, newest first, `?page=` (nuqs). The profile in the page's
 * language, else the default locale's with a notice; the articles are in
 * the served profile's language.
 */
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { createSerializer, useQueryStates } from 'nuqs'
import { useDeferredValue } from 'react'

import { richTextToSearchText } from '@cms/shared/search'

import { ArticleGrid } from '@/components/content/article-grid'
import { AuthorAvatar, AuthorLinks } from '@/components/content/authors'
import { BackLink } from '@/components/content/back-link'
import { Prose } from '@/components/content/prose'
import { FallbackNotice, useContentLang } from '@/components/i18n/fallback-notice'
import { ContentContainer } from '@/components/layout/content-container'
import { NotFoundPage } from '@/components/status/error-page'
import { localizeHref } from '@/lib/i18n/locales'
import { useLocale, useLocalizeHref } from '@/lib/i18n/queries'
import { localizedDocument } from '@/lib/i18n/routing'
import { searchValidator } from '@/lib/search'
import { breadcrumbJsonLd, jsonLd, profilePageJsonLd } from '@/lib/utils/json-ld'
import { seoHead } from '@/lib/utils/meta'

import { langOf } from '../-page'
import { homeCrumb, loadSeoSite } from '../-seo'
import { articleCardQueries } from '@/lib/strapi/article-cards'
import { authorPath, authorQueries, authorSearch } from '../authors/-queries'

const serialize = createSerializer(authorSearch)
const validate = searchValidator(authorSearch)

export const Route = createFileRoute('/{-$locale}/authors/$authorSlug')({
  validateSearch: (search: Record<string, unknown>) => validate(search),
  loaderDeps: ({ search }) => ({ page: search.page ?? authorSearch.page.defaultValue }),
  loader: async ({ context, params, deps }) => {
    const author = (await context.queryClient.ensureQueryData(authorQueries.bySlug(params.authorSlug, langOf(context)))).data[0]
    if (!author?.slug) throw notFound()
    const languages = localizedDocument(author, authorPath, context)
    const locale = author.locale ?? context.locale
    const [site] = await Promise.all([
      loadSeoSite(context),
      context.queryClient.ensureQueryData(articleCardQueries.byTagOrAuthor({ page: deps.page, locale, author: author.slug })),
    ])
    const bio = richTextToSearchText(author.bio)
    return {
      author: {
        name: author.name,
        role: author.role,
        bio,
        avatar: author.avatar,
        links: (author.socialLinks ?? []).map((link) => link.url),
        updatedAt: author.updatedAt,
        locale,
      },
      site,
      listPath: localizeHref('/articles', context.locale, context.localeConfig),
      ...languages,
    }
  },
  head: ({ loaderData, match }) => {
    const t = translatorOf(match.context)
    if (!loaderData) return { meta: [{ title: 'Author Not Found' }] }
    const { author, site, links, alternates, listPath } = loaderData
    return seoHead({
      title: author.name,
      description: author.bio || (author.role ? `${author.name}, ${author.role}.` : `Articles by ${author.name}.`),
      languages: { links },
      site,
      images: [author.avatar],
      jsonLd: (url) => [
        jsonLd(profilePageJsonLd({ ...author, avatarUrl: author.avatar?.url }, { url, site })),
        jsonLd(
          breadcrumbJsonLd(
            [homeCrumb(site, t), { name: t('articles.title'), path: listPath }, { name: author.name, path: alternates?.[site.locale] ?? url }],
            site.origin,
          ),
        ),
      ],
    })
  },
  component: AuthorPage,
  notFoundComponent: () => (
    <AuthorNotFound />
  ),
})

function AuthorPage() {
  const t = useT()
  const { authorSlug } = Route.useParams()
  const { locale, config } = useLocale()
  const localize = useLocalizeHref()
  const [{ page }, setSearch] = useQueryStates(authorSearch, { history: 'push' })
  const deferredPage = useDeferredValue(page)
  const author = useSuspenseQuery(authorQueries.bySlug(authorSlug, { locale, defaultLocale: config.defaultLocale })).data.data[0]
  const lang = useContentLang(author)
  const { data: articles, meta } = useSuspenseQuery(
    articleCardQueries.byTagOrAuthor({ page: deferredPage, locale: author?.locale ?? locale, author: author?.slug ?? authorSlug }),
  ).data
  if (!author) return null
  const total = meta.pagination.total

  return (
    <>
      <FallbackNotice document={author} kind="author" />
      <ContentContainer className="py-16 sm:py-24">
        <BackLink to="/{-$locale}/articles">{t('articles.all')}</BackLink>
        <header lang={lang} className="mt-10 flex max-w-3xl flex-col gap-8 sm:flex-row sm:items-start">
          <AuthorAvatar author={author} className="size-28 text-3xl sm:size-32" />
          <div className="min-w-0">
            <h1 className="text-5xl leading-[1.05] font-semibold sm:text-6xl">{author.name}</h1>
            {author.role && <p className="mt-3 text-lg text-muted-foreground">{author.role}</p>}
            {author.bio && <Prose source={author.bio} className="mt-6 text-lg" />}
            <AuthorLinks author={author} withPage={false} className="mt-6" />
            <p className="mt-6 text-sm text-muted-foreground">{t('taxonomy.articleCount', { count: total })}</p>
          </div>
        </header>
        <section aria-labelledby="author-articles" lang={lang} className="mt-12 border-t pt-12 sm:mt-16">
          <h2 id="author-articles" className="mb-10 text-3xl font-semibold sm:text-4xl">
            {t('taxonomy.articlesBy', { name: author.name })}
          </h2>
          <ArticleGrid
            articles={articles}
            page={deferredPage}
            pageCount={meta.pagination.pageCount}
            stale={page !== deferredPage}
            hrefFor={(p) => localize(serialize(authorPath(authorSlug), { page: p }))}
            onSelect={(p) => void setSearch({ page: p }, { scroll: true })}
            empty={{ title: `No articles by ${author.name} yet`, description: 'Their articles appear here as soon as they are published.' }}
          />
        </section>
      </ContentContainer>
    </>
  )
}

function AuthorNotFound() {
  const t = useT()
  return (
    <NotFoundPage
      title={t('taxonomy.authorNotFound')}
      description={t('taxonomy.authorNotFoundText')}
      back={{ to: '/{-$locale}/articles', label: t('articles.all') }}
    />
  )
}
