/**
 * Article detail.
 */
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, notFound } from '@tanstack/react-router'

import { usePreview } from '@/lib/preview/queries'
import type * as React from 'react'

import { AuthorBox, AuthorByline } from '@/components/content/authors'
import { BackLink } from '@/components/content/back-link'
import { CategoryBadge } from '@/components/content/category-badge'
import { CoverImage } from '@/components/content/cover-image'
import { Prose } from '@/components/content/prose'
import { RelatedArticles } from '@/components/content/related-articles'
import { TagList } from '@/components/content/tags'
import { cn } from '@/lib/utils'
import { articleJsonLd, breadcrumbJsonLd, jsonLd } from '@/lib/utils/json-ld'
import { seoHead } from '@/lib/utils/meta'

import { FallbackNotice, useContentLang } from '@/components/i18n/fallback-notice'
import { localizeHref } from '@/lib/i18n/locales'
import { useLocale, useLocalizeHref } from '@/lib/i18n/queries'
import { localizedDocument } from '@/lib/i18n/routing'

import { langOf } from '../-page'
import { homeCrumb, loadSeoSite } from '../-seo'
import { articlePath, articleQueries } from '../articles/-queries'
import { authorPath } from '../authors/-queries'
import { NotFoundPage } from '@/components/status/error-page'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'

export const Route = createFileRoute('/{-$locale}/articles/$articleSlug')({
  loader: async ({ context, params }) => {
    const article = (await context.queryClient.ensureQueryData(articleQueries.bySlug(params.articleSlug, langOf(context), context.preview))).data[0]
    if (!article) throw notFound()
    // Server-rendered with the article, in the served version's language (the
    // default locale's on a fallback page). A failure only leaves the section out.
    const [site] = await Promise.all([
      loadSeoSite(context),
      context.queryClient
        .ensureQueryData(articleQueries.related(article.slug ?? params.articleSlug, article.locale ?? context.locale))
        .catch(() => undefined),
    ])
    const { metadata, title, excerpt, publishedAt, updatedAt, locale, category, coverImage } = article
    // Each author with their page, in the page's language (structured data).
    const authors = (article.authors ?? []).map((author) => ({
      name: author.name,
      path: author.slug ? localizeHref(authorPath(author.slug), context.locale, context.localeConfig) : null,
    }))
    return {
      article: { metadata, title, excerpt, authors, publishedAt, updatedAt, locale, category: category ? { name: category.name } : null, coverImage },
      site,
      listPath: localizeHref('/articles', context.locale, context.localeConfig),
      ...localizedDocument(article, articlePath, context),
    }
  },
  head: ({ loaderData, match }) => {
    const t = translatorOf(match.context)
    if (!loaderData) return { meta: [{ title: t('articles.notFound') }] }
    const { article, site, links, alternates, listPath } = loaderData
    return seoHead({
      metadata: article.metadata,
      title: article.title,
      description: article.excerpt,
      languages: { links },
      site,
      images: [article.coverImage],
      type: 'article',
      article: {
        publishedTime: article.publishedAt,
        modifiedTime: article.updatedAt,
        section: article.category?.name,
      },
      jsonLd: (url) => [
        jsonLd(
          articleJsonLd(
            {
              ...article,
              excerpt: article.excerpt || article.metadata?.metaDescription,
              images: [article.metadata?.shareImage?.url, article.coverImage?.url],
            },
            { url, site },
          ),
        ),
        jsonLd(
          breadcrumbJsonLd(
            [homeCrumb(site, t), { name: t('articles.title'), path: listPath }, { name: article.title, path: alternates?.[site.locale] ?? url }],
            site.origin,
          ),
        ),
      ],
    })
  },
  component: ArticleDetailPage,
  notFoundComponent: ArticleNotFound,
})

function ArticleNotFound() {
  const t = useT()
  return <NotFoundPage title={t('articles.notFound')} description={t('articles.notFoundText')} back={{ to: '/{-$locale}/articles', label: t('articles.all') }} />
}

function ArticleDetailPage() {
  const { articleSlug } = Route.useParams()
  const { locale, config } = useLocale()
  const article = useSuspenseQuery(articleQueries.bySlug(articleSlug, { locale, defaultLocale: config.defaultLocale }, usePreview())).data.data[0]
  const lang = useContentLang(article)
  const localize = useLocalizeHref()
  const t = useT()
  if (!article) return null

  return (
    <>
    <FallbackNotice document={article} kind="article" />
    <article lang={lang} className="pb-24">
      <header className="mx-auto max-w-4xl px-4 pt-12 sm:px-6 sm:pt-16 lg:pt-24">
        <div>
          <BackLink to="/{-$locale}/articles">{t('articles.all')}</BackLink>
        </div>
        {article.category && (
          <a
            href={localize(`/articles?category=${encodeURIComponent(article.category.slug ?? '')}`)}
            className="mt-10 block w-fit rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <CategoryBadge>{article.category.name}</CategoryBadge>
          </a>
        )}
        <h1 className={cn('text-4xl leading-[1.05] font-semibold sm:text-6xl lg:text-7xl', article.category ? 'mt-5' : 'mt-10')}>
          {article.title}
        </h1>
        {article.excerpt && (
          <p className="mt-6 max-w-2xl text-pretty text-xl leading-relaxed text-muted-foreground sm:text-2xl">
            {article.excerpt}
          </p>
        )}
        <TagList tags={article.tags} className="mt-6" />
        <dl className="mt-10 flex flex-wrap gap-x-10 gap-y-4 border-t pt-6 text-sm">
          {article.authors.length > 0 && (
            <MetaItem label={t('content.writtenBy')}>
              <AuthorByline authors={article.authors} label="" className="mt-2" />
            </MetaItem>
          )}
          {article.publishedAt && (
            <MetaItem label={t('content.published')}>
              <time dateTime={article.publishedAt}>{t.date(article.publishedAt, 'long')}</time>
            </MetaItem>
          )}
          {article.readingTime ? <MetaItem label={t('content.readingTime')}>{t('content.readMinutes', { count: article.readingTime })}</MetaItem> : null}
        </dl>
      </header>

      {article.coverImage && (
        <div className="mx-auto mt-12 max-w-6xl px-4 sm:mt-16 sm:px-6 lg:px-8">
          <CoverImage image={article.coverImage} title={article.title} eager sizes="(min-width: 72rem) 72rem, 100vw" className="max-h-[38rem]" />
        </div>
      )}

      <div className="mx-auto mt-12 max-w-4xl px-4 sm:mt-16 sm:px-6">
        {article.content ? (
          <Prose source={article.content} />
        ) : (
          <p className="max-w-prose text-lg text-muted-foreground">{t('content.noText')}</p>
        )}
        <AuthorBox authors={article.authors} />
        <footer className="mt-20 flex flex-wrap items-center justify-between gap-4 border-t pt-8">
          <BackLink to="/{-$locale}/articles">{t('articles.back')}</BackLink>
          {article.category && (
            <a
              href={localize(`/articles?category=${encodeURIComponent(article.category.slug ?? '')}`)}
              className="text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:underline"
            >
              {t('content.moreIn', { category: article.category.name })}
            </a>
          )}
        </footer>
      </div>
    </article>
    <ArticleRelated slug={article.slug ?? articleSlug} locale={article.locale ?? locale} lang={lang} />
    </>
  )
}

/* From the loader's cache (server-rendered); left out while missing or on error. */
function ArticleRelated({ slug, locale, lang }: { slug: string; locale: string; lang?: string }) {
  const articles = useQuery(articleQueries.related(slug, locale)).data?.data ?? []
  return <RelatedArticles articles={articles} lang={lang} />
}

function MetaItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-medium">{children}</dd>
    </div>
  )
}
