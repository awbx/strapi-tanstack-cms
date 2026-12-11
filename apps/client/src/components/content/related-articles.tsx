import { ContentContainer } from '@/components/layout/content-container'

import { ArticleCard, type ArticleSummary } from './article-card'
import { useT } from '@/lib/i18n/use-t'

/*
 * "Related articles" at the end of an article: the cards Strapi picked
 * (GET /api/articles/:slug/related: the editor's, then those sharing a tag, then the same category's,
 * then the newest). Nothing at all when there are none.
 */
export function RelatedArticles({
  articles,
  lang,
}: {
  articles: Array<ArticleSummary & { documentId: string }>
  /** Their language when it is not the page's (a fallback page). */
  lang?: string
}) {
  const t = useT()
  if (articles.length === 0) return null
  return (
    <section aria-labelledby="related-articles-heading" lang={lang} className="border-t py-20 sm:py-28">
      <ContentContainer>
        <h2 id="related-articles-heading" className="mb-12 text-4xl leading-tight font-semibold sm:text-5xl">
          {t('content.related')}
        </h2>
        <div className="grid grid-cols-1 gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
          {articles.map((article) => (
            <ArticleCard key={article.documentId} article={article} headingLevel="h3" />
          ))}
        </div>
      </ContentContainer>
    </section>
  )
}
