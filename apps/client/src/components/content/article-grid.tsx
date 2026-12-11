import type * as React from 'react'

import { ListPagination } from '@/components/lists/list-controls'
import { cn } from '@/lib/utils'

import { ArticleCard, type ArticleSummary } from './article-card'
import { ListEmpty } from './list-layout'

/**
 * A page of article cards with the pagination under it (a tag's or an
 * author's articles). `stale`: the next page is loading, the current one
 * stays on screen, dimmed.
 */
export function ArticleGrid({
  articles,
  page,
  pageCount,
  hrefFor,
  onSelect,
  stale = false,
  empty,
}: {
  articles: ReadonlyArray<ArticleSummary & { documentId: string }>
  page: number
  pageCount: number
  hrefFor: (page: number) => string
  onSelect: (page: number) => void
  stale?: boolean
  empty: { title: string; description: string; action?: React.ReactNode }
}) {
  return (
    <div aria-busy={stale} className={cn('motion-safe:transition-opacity', stale && 'opacity-60')}>
      {articles.length === 0 ? (
        <ListEmpty title={empty.title} description={empty.description}>
          {empty.action}
        </ListEmpty>
      ) : (
        <div className="grid grid-cols-1 gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
          {articles.map((article) => (
            <ArticleCard key={article.documentId} article={article} />
          ))}
        </div>
      )}
      <ListPagination page={page} pageCount={pageCount} hrefFor={hrefFor} onSelect={onSelect} />
    </div>
  )
}
