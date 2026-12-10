/**
 * Article detail.
 */
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, notFound } from '@tanstack/react-router'

import { usePreview } from '@/lib/preview/queries'
import { formatDate } from '@/lib/utils/date'
import { strapiMetadataToMeta } from '@/lib/utils/meta'
import { normalizeStrapiUrl } from '@/lib/utils/url'

import { articleQueries } from './articles/-queries'

export const Route = createFileRoute('/articles/$articleSlug')({
  loader: async ({ context: { queryClient, preview }, params }) => {
    const article = (await queryClient.ensureQueryData(articleQueries.bySlug(params.articleSlug, preview))).data[0]
    if (!article) throw notFound()
    return { metadata: article.metadata, title: article.title, excerpt: article.excerpt }
  },
  head: ({ loaderData }) => ({
    meta: loaderData
      ? strapiMetadataToMeta(loaderData.metadata ?? undefined, {
          defaultTitle: loaderData.title,
          defaultDescription: loaderData.excerpt ?? undefined,
        })
      : [{ title: 'Article Not Found' }],
  }),
  component: ArticleDetailPage,
  notFoundComponent: () => (
    <div className="container mx-auto py-16 text-center">
      <h1 className="text-4xl font-bold mb-4">Article Not Found</h1>
      <a href="/articles" className="text-blue-600 hover:underline">
        Back to Articles
      </a>
    </div>
  ),
})

function ArticleDetailPage() {
  const { articleSlug } = Route.useParams()
  const article = useSuspenseQuery(articleQueries.bySlug(articleSlug, usePreview())).data.data[0]
  if (!article) return null

  return (
    <div className="container mx-auto py-16 max-w-3xl">
      {article.category && <span className="text-sm text-blue-600 font-medium">{article.category.name}</span>}
      <h1 className="text-4xl font-bold mt-2 mb-4">{article.title}</h1>
      <div className="flex items-center gap-4 text-sm text-gray-500 mb-8">
        {article.author && <span>By {article.author}</span>}
        {article.readingTime && <span>{article.readingTime} min read</span>}
        {article.publishedAt && <span>{formatDate(article.publishedAt)}</span>}
      </div>
      {article.coverImage && (
        <img
          src={normalizeStrapiUrl(article.coverImage.url)}
          alt={article.coverImage.alternativeText ?? article.title}
          className="w-full rounded-lg mb-8"
        />
      )}
      {article.excerpt && <p className="text-xl text-gray-600 mb-8">{article.excerpt}</p>}
      {article.content && (
        <div className="prose prose-lg max-w-none">
          {/* TODO: render Lexical rich text nodes */}
          <p className="text-gray-500 italic">Rich text content rendering not yet implemented.</p>
        </div>
      )}
    </div>
  )
}
