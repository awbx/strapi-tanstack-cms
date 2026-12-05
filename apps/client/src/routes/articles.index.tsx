/**
 * Articles list: `?page=` and `?category=` (nuqs).
 */
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { createSerializer, useQueryStates } from 'nuqs'

import { CategoryFilter, ListPagination } from '@/components/lists/list-controls'
import { searchValidator } from '@/lib/search'
import { normalizeStrapiUrl } from '@/lib/utils/url'

import { categoryQueries } from './-queries'
import { articleQueries, articlesSearch } from './articles/-queries'

const serialize = createSerializer(articlesSearch)
// Wrapped in an arrow below: passed directly, the generic call leaves the
// route's search type as {} (inference inside createFileRoute's options).
const validate = searchValidator(articlesSearch)

export const Route = createFileRoute('/articles/')({
  validateSearch: (search: Record<string, unknown>) => validate(search),
  loaderDeps: ({ search }) => ({
    page: search.page ?? articlesSearch.page.defaultValue,
    category: search.category ?? null,
  }),
  loader: async ({ context: { queryClient }, deps }) => {
    await Promise.all([
      queryClient.ensureQueryData(articleQueries.list(deps)),
      queryClient.ensureQueryData(categoryQueries.list()),
    ])
  },
  head: () => ({
    meta: [{ title: 'Articles' }, { name: 'description', content: 'Browse all articles.' }],
  }),
  component: ArticlesPage,
})

function ArticlesPage() {
  const [{ page, category }, setSearch] = useQueryStates(articlesSearch, { history: 'push', scroll: true })
  const { data: articles, meta } = useSuspenseQuery(articleQueries.list({ page, category })).data
  const categories = useSuspenseQuery(categoryQueries.list()).data.data

  return (
    <div className="container mx-auto py-16">
      <h1 className="text-4xl font-bold mb-8">Articles</h1>
      <CategoryFilter
        categories={categories}
        value={category}
        hrefFor={(c) => serialize('/articles', { category: c })}
        onSelect={(c) => void setSearch({ category: c, page: null })}
      />

      {articles.length === 0 ? (
        <p className="text-gray-600">No articles found.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {articles.map((article) => (
            <article key={article.documentId} className="border rounded-lg overflow-hidden">
              {article.coverImage && (
                <img
                  src={normalizeStrapiUrl(article.coverImage.url)}
                  alt={article.coverImage.alternativeText ?? article.title}
                  className="w-full h-48 object-cover"
                />
              )}
              <div className="p-6">
                {article.category && (
                  <span className="text-sm text-blue-600 font-medium">{article.category.name}</span>
                )}
                <h2 className="text-xl font-semibold mt-2 mb-3">
                  <a href={`/articles/${article.slug}`} className="hover:text-blue-600">
                    {article.title}
                  </a>
                </h2>
                {article.excerpt && <p className="text-gray-600 text-sm">{article.excerpt}</p>}
                <div className="mt-4 flex items-center gap-4 text-sm text-gray-500">
                  {article.author && <span>{article.author}</span>}
                  {article.readingTime && <span>{article.readingTime} min read</span>}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <ListPagination
        page={page}
        pageCount={meta.pagination.pageCount}
        hrefFor={(p) => serialize('/articles', { page: p, category })}
        onSelect={(p) => void setSearch({ page: p })}
      />
    </div>
  )
}
