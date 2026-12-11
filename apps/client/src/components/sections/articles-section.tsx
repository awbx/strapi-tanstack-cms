/**
 * Articles Section component
 * Renders a preview of the latest articles embedded in a page dynamic zone:
 * the CMS-configured title and description, the newest articles as cards,
 * and a link to the full listing.
 */
import { useQuery } from '@tanstack/react-query'

import { ArticleCard } from '@/components/content/article-card'
import { ContentHeading, PreviewSkeleton } from '@/components/content/section-preview'
import { ContentContainer } from '@/components/layout/content-container'
import { useLocale } from '@/lib/i18n/queries'
import type { SectionOf } from '@/lib/strapi/types'
import { articleQueries } from '@/routes/articles/-queries'
import { useT } from '@/lib/i18n/use-t'

export function ArticlesSection(data: SectionOf<'sections.articles-section'>) {
  const { locale } = useLocale()
  // Not prefetched by the page loader: loads after the page, behind a skeleton.
  const { data: result, isPending } = useQuery(articleQueries.list({ page: 1, category: null, locale }))
  const t = useT()
  const count = data.articlesCount ?? 3
  const articles = result?.data.slice(0, count) ?? []
  if (!isPending && articles.length === 0 && !data.title) return null

  return (
    <section className="py-20 sm:py-28">
      <ContentContainer>
        <ContentHeading title={data.title} description={data.description} link={data.viewAllLink} />
        {isPending ? (
          <PreviewSkeleton count={Math.min(count, 3)} className="sm:grid-cols-2 lg:grid-cols-3" itemClassName="h-96" />
        ) : articles.length > 0 ? (
          <div className="grid grid-cols-1 gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
            {articles.map((article) => (
              <ArticleCard key={article.documentId} article={article} headingLevel="h3" />
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground">{t('articles.sectionEmpty')}</p>
        )}
      </ContentContainer>
    </section>
  )
}
