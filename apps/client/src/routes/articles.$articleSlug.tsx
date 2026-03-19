/**
 * Article detail route
 */

import { createFileRoute } from '@tanstack/react-router'
import { strapiClient } from '@/lib/strapi/fetcher'
import type { StrapiCollectionResponse, StrapiArticle } from '@/lib/strapi/generated/types'
import { articlePopulate } from '@/lib/strapi/populations'

async function fetchArticleBySlug(slug: string): Promise<StrapiArticle> {
  const response = await strapiClient<StrapiCollectionResponse<StrapiArticle>>('articles', {
    filters: { slug },
    populate: articlePopulate,
  })
  if (!response?.data || response.data.length === 0) {
    throw new Error('Article not found')
  }
  return response.data[0]
}

export const Route = createFileRoute('/articles/$articleSlug')({
  loader: ({ params }) => fetchArticleBySlug(params.articleSlug),
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData?.metadata?.metaTitle ?? loaderData?.title },
      { name: 'description', content: loaderData?.metadata?.metaDescription ?? loaderData?.excerpt ?? '' },
      { property: 'og:title', content: loaderData?.metadata?.metaTitle ?? loaderData?.title },
      ...(loaderData?.metadata?.shareImage
        ? [{ property: 'og:image', content: `${import.meta.env.VITE_STRAPI_URL ?? 'http://localhost:1337'}${loaderData.metadata.shareImage.url}` }]
        : []),
      { name: 'twitter:card', content: loaderData?.metadata?.twitterCardType ?? 'summary' },
    ],
  }),
  component: ArticleDetailPage,
  errorComponent: ({ error }) => (
    <div className="container mx-auto py-16 text-center">
      <h1 className="text-4xl font-bold mb-4">Article Not Found</h1>
      <p className="text-gray-600 mb-8">{error.message}</p>
      <a href="/articles" className="text-blue-600 hover:underline">Back to Articles</a>
    </div>
  ),
})

function ArticleDetailPage() {
  const article = Route.useLoaderData()

  return (
    <div className="container mx-auto py-16 max-w-3xl">
      {article.category && (
        <span className="text-sm text-blue-600 font-medium">{article.category.name}</span>
      )}
      <h1 className="text-4xl font-bold mt-2 mb-4">{article.title}</h1>
      <div className="flex items-center gap-4 text-sm text-gray-500 mb-8">
        {article.author && <span>By {article.author}</span>}
        {article.readingTime && <span>{article.readingTime} min read</span>}
        {article.publishedAt && (
          <span>{new Date(article.publishedAt).toLocaleDateString()}</span>
        )}
      </div>
      {article.coverImage && (
        <img
          src={`${import.meta.env.VITE_STRAPI_URL ?? 'http://localhost:1337'}${article.coverImage.url}`}
          alt={article.coverImage.alternativeText ?? article.title}
          className="w-full rounded-lg mb-8"
        />
      )}
      {article.excerpt && (
        <p className="text-xl text-gray-600 mb-8">{article.excerpt}</p>
      )}
      {article.content && (
        <div className="prose prose-lg max-w-none">
          {/* TODO: render Lexical rich text nodes */}
          <p className="text-gray-500 italic">Rich text content rendering not yet implemented.</p>
        </div>
      )}
    </div>
  )
}
