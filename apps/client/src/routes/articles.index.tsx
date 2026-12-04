/**
 * Articles listing route
 */

import { createFileRoute } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { strapiClient } from '@/lib/strapi/fetcher'
import type { StrapiCollectionResponse, StrapiArticle } from '@/lib/strapi/generated/types'
import { articlePopulate } from '@/lib/strapi/populations'

const fetchArticles = createServerFn({ method: 'GET' }).handler(async () => {
  const response = await strapiClient<StrapiCollectionResponse<StrapiArticle>>('articles', {
    populate: articlePopulate,
    sort: ['publishedAt:desc'],
    pagination: { page: 1, pageSize: 12 },
  })
  return response?.data ?? []
})

export const Route = createFileRoute('/articles')({
  loader: () => fetchArticles(),
  head: () => ({
    meta: [
      { title: 'Articles' },
      { name: 'description', content: 'Browse all articles.' },
    ],
  }),
  component: ArticlesPage,
})

function ArticlesPage() {
  const articles = Route.useLoaderData()

  if (articles.length === 0) {
    return (
      <div className="container mx-auto py-16 text-center">
        <h1 className="text-4xl font-bold mb-4">Articles</h1>
        <p className="text-gray-600">No articles found.</p>
      </div>
    )
  }

  return (
    <div className="container mx-auto py-16">
      <h1 className="text-4xl font-bold mb-8">Articles</h1>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
        {articles.map((article) => (
          <article key={article.documentId} className="border rounded-lg overflow-hidden">
            {article.coverImage && (
              <img
                src={`${import.meta.env.VITE_STRAPI_URL ?? 'http://localhost:1337'}${article.coverImage.url}`}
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
    </div>
  )
}
