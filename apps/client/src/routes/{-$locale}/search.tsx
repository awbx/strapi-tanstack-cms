/**
 * Site search: `/search?q=&type=&page=` (nuqs), results from Meilisearch
 * through the `searchFn` server function, in the page's language only.
 * Rendered on the server (the loader fills the query cache), `noindex`.
 * Only with FEATURES.search (@cms/shared); a 404 otherwise.
 */
import { SEARCH_FEATURES } from '@cms/shared'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { createSerializer, useQueryStates } from 'nuqs'

import { ContentContainer } from '@/components/layout/content-container'
import { SearchPageView, type SearchState } from '@/components/search/search-page'
import { requireFeature } from '@/lib/auth/features'
import { languageName } from '@/lib/i18n/locales'
import { useLocale, useLocalizeHref } from '@/lib/i18n/queries'
import { sharedPage } from '@/lib/i18n/routing'
import { searchValidator } from '@/lib/search'
import { searchQueries } from '@/lib/site-search/queries'
import { normalizeSearchParams, searchPageParsers, SEARCH_PAGE_SIZE } from '@/lib/site-search/schema'
import { translatorOf } from '@/lib/i18n/translate'

const serialize = createSerializer(searchPageParsers)
const validate = searchValidator(searchPageParsers)

export const Route = createFileRoute('/{-$locale}/search')({
  validateSearch: (search: Record<string, unknown>) => validate(search),
  beforeLoad: () => requireFeature(SEARCH_FEATURES.enabled),
  loaderDeps: ({ search }) => normalizeSearchParams(search),
  loader: async ({ context, deps }) => {
    const { queryClient, locale } = context
    if (deps.q) await queryClient.ensureQueryData(searchQueries.results({ ...deps, locale, pageSize: SEARCH_PAGE_SIZE }))
    return { ...sharedPage('/search', context), q: deps.q }
  },
  head: ({ loaderData, match }) => {
    const t = translatorOf(match.context)
    return {
    links: loaderData?.links,
    meta: [
      { title: loaderData?.q ? t('search.metaQuery', { query: loaderData.q }) : t('search.title') },
      { name: 'description', content: t('search.metaDescription') },
      // Result pages are endless and thin: never in a search engine's index.
      { name: 'robots', content: 'noindex, follow' },
    ],
    }
  },
  component: SearchPage,
})

function SearchPage() {
  const [search, setSearch] = useQueryStates(searchPageParsers, { history: 'push' })
  const { q, type, page } = normalizeSearchParams(search)
  const { locale } = useLocale()
  const localize = useLocalizeHref()
  const { data, isPlaceholderData } = useQuery({
    ...searchQueries.results({ q, type, page, locale, pageSize: SEARCH_PAGE_SIZE }),
    enabled: !!q,
    // Keep the current results on screen while the next page or tab loads.
    placeholderData: keepPreviousData,
  })

  const state = { q, type, page }
  const next = (change: Partial<SearchState>): SearchState => ({ ...state, ...change })
  const hrefFor = (change: Partial<SearchState>) => {
    const { q: nq, type: nt, page: np } = next(change)
    return localize(serialize('/search', { q: nq || null, type: nt, page: np > 1 ? np : null }))
  }

  return (
    <ContentContainer className="py-16 sm:py-24">
      <SearchPageView
        q={q}
        type={type}
        page={page}
        result={q ? (data ?? null) : null}
        stale={isPlaceholderData}
        action={localize('/search')}
        languageName={languageName(locale)}
        hrefFor={hrefFor}
        onNavigate={(change, options) => {
          const { q: nq, type: nt, page: np } = next(change)
          void setSearch({ q: nq || null, type: nt, page: np > 1 ? np : null }, { scroll: options?.scroll })
        }}
      />
    </ContentContainer>
  )
}
