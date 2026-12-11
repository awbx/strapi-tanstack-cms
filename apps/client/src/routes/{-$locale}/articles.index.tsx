/**
 * Articles list: `?page=` and `?category=` (nuqs).
 */
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Rss } from 'lucide-react'
import { createSerializer, useQueryStates } from 'nuqs'
import { useDeferredValue } from 'react'

import { ArticleCard, FeaturedArticle } from '@/components/content/article-card'
import { ListEmpty, ListHeader } from '@/components/content/list-layout'
import { ContentContainer } from '@/components/layout/content-container'
import { CategoryFilter, ListPagination } from '@/components/lists/list-controls'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { feedPath } from '@/lib/seo/feed'
import { searchValidator } from '@/lib/search'

import { useLocale, useLocalizeHref } from '@/lib/i18n/queries'
import { sharedPage } from '@/lib/i18n/routing'
import { breadcrumbJsonLd, jsonLd } from '@/lib/utils/json-ld'
import { seoHead } from '@/lib/utils/meta'

import { categoryQueries } from '../-queries'
import { homeCrumb, loadSeoSite } from '../-seo'
import { articleQueries, articlesSearch } from '../articles/-queries'

const serialize = createSerializer(articlesSearch)
// Wrapped in an arrow below: passed directly, the generic call leaves the
// route's search type as {} (inference inside createFileRoute's options).
const validate = searchValidator(articlesSearch)

export const Route = createFileRoute('/{-$locale}/articles/')({
  validateSearch: (search: Record<string, unknown>) => validate(search),
  loaderDeps: ({ search }) => ({
    page: search.page ?? articlesSearch.page.defaultValue,
    category: search.category ?? null,
  }),
  loader: async ({ context, deps }) => {
    const { queryClient, locale } = context
    const [site] = await Promise.all([
      loadSeoSite(context),
      queryClient.ensureQueryData(articleQueries.list({ ...deps, locale })),
      queryClient.ensureQueryData(categoryQueries.list(locale)),
    ])
    return { site, ...sharedPage('/articles', context) }
  },
  head: ({ loaderData }) => {
    if (!loaderData) return { meta: [{ title: 'Articles' }] }
    const { site, links } = loaderData
    return seoHead({
      title: 'Articles',
      description: 'Browse all articles.',
      languages: { links },
      site,
      jsonLd: (url) => [jsonLd(breadcrumbJsonLd([homeCrumb(site), { name: 'Articles', path: url }], site.origin))],
    })
  },
  component: ArticlesPage,
})

function ArticlesPage() {
  const [{ page, category }, setSearch] = useQueryStates(articlesSearch, { history: 'push' })
  const { locale, config } = useLocale()
  const localize = useLocalizeHref()
  // Query with deferred params: React keeps the current list on screen while
  // the next one loads, instead of suspending to the route's fallback.
  const deferredPage = useDeferredValue(page)
  const deferredCategory = useDeferredValue(category)
  const stale = page !== deferredPage || category !== deferredCategory
  const { data: articles, meta } = useSuspenseQuery(
    articleQueries.list({ page: deferredPage, category: deferredCategory, locale }),
  ).data
  const categories = useSuspenseQuery(categoryQueries.list(locale)).data.data

  const categoryName = categories.find((c) => c.slug === deferredCategory)?.name
  // The newest article leads the first page of each list.
  const [featured, ...rest] = deferredPage === 1 ? articles : []
  const grid = deferredPage === 1 ? rest : articles

  return (
    <ContentContainer className="py-16 sm:py-24">
      <ListHeader title="Articles" description="Notes, guides and news from the Acme team." />
      {/* A plain link: the feed is a server route, not a page of the app. */}
      <a
        href={feedPath(locale, config)}
        type="application/rss+xml"
        className="group mt-6 inline-flex items-center gap-2 rounded-md text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <Rss aria-hidden className="size-4" />
        RSS feed
      </a>
      <div className="mt-10 mb-12 border-b pb-6 sm:mt-14">
        <CategoryFilter
          categories={categories}
          value={category}
          hrefFor={(c) => localize(serialize('/articles', { category: c }))}
          onSelect={(c) => void setSearch({ category: c, page: null })}
        />
      </div>

      <div aria-busy={stale} className={cn('motion-safe:transition-opacity', stale && 'opacity-60')}>
        {articles.length === 0 ? (
          <ListEmpty
            title={categoryName ? `No articles in ${categoryName} yet` : 'No articles here yet'}
            description="New articles appear here as soon as they are published. In the meantime, browse everything else."
          >
            <Button asChild size="lg">
              <a
                href={localize(serialize('/articles', {}))}
                onClick={(event) => {
                  event.preventDefault()
                  void setSearch({ category: null, page: null })
                }}
              >
                Show all articles
              </a>
            </Button>
          </ListEmpty>
        ) : (
          <>
            {featured && <FeaturedArticle article={featured} />}
            {grid.length > 0 && (
              <div
                className={cn(
                  'grid grid-cols-1 gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3',
                  featured && 'mt-16 border-t pt-16 sm:mt-20 sm:pt-20',
                )}
              >
                {grid.map((article) => (
                  <ArticleCard key={article.documentId} article={article} />
                ))}
              </div>
            )}
          </>
        )}

        <ListPagination
          page={deferredPage}
          pageCount={meta.pagination.pageCount}
          hrefFor={(p) => localize(serialize('/articles', { page: p, category }))}
          onSelect={(p) => void setSearch({ page: p }, { scroll: true })}
        />
      </div>
    </ContentContainer>
  )
}
