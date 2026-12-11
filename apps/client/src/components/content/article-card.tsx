import { Link } from '@tanstack/react-router'

import { cn } from '@/lib/utils'

import { AuthorByline, type AuthorSummary } from './authors'
import { CategoryBadge } from './category-badge'
import { CoverImage, type CoverMedia } from './cover-image'
import { useT } from '@/lib/i18n/use-t'
import { TagList, type TagSummary } from './tags'

/** The fields a card needs, as the list query returns them. */
export interface ArticleSummary {
  title: string
  slug: string | null
  excerpt?: string | null
  authors?: ReadonlyArray<AuthorSummary> | null
  tags?: ReadonlyArray<TagSummary> | null
  readingTime?: number | null
  publishedAt?: string | null
  coverImage?: CoverMedia | null
  category?: { name: string } | null
}

export function ArticleMeta({ article, className }: { article: ArticleSummary; className?: string }) {
  const t = useT()
  if (!article.publishedAt && !article.readingTime) return null
  return (
    <p className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground', className)}>
      {article.publishedAt && <time dateTime={article.publishedAt}>{t.date(article.publishedAt)}</time>}
      {article.readingTime ? <span>{t('content.readTime', { count: article.readingTime })}</span> : null}
    </p>
  )
}

/*
 * The whole card is one link (the title's, stretched over it), so the focus
 * ring goes on the card.
 */
export function ArticleCard({ article, headingLevel = 'h2' }: { article: ArticleSummary; headingLevel?: 'h2' | 'h3' }) {
  const Heading = headingLevel
  return (
    <article className="group relative flex flex-col rounded-2xl has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring has-[a:focus-visible]:ring-offset-4 has-[a:focus-visible]:ring-offset-background">
      <div className="overflow-hidden rounded-2xl">
        <CoverImage
          image={article.coverImage}
          title={article.title}
          sizes="(min-width: 1024px) 24rem, (min-width: 640px) 50vw, 100vw"
          className="aspect-[4/3] motion-safe:transition-transform motion-safe:duration-500 group-hover:scale-[1.02]"
        />
      </div>
      <div className="flex flex-1 flex-col pt-5">
        {article.category && <CategoryBadge className="mb-3 self-start">{article.category.name}</CategoryBadge>}
        <Heading className="text-2xl leading-snug font-semibold">
          <Link
            to="/{-$locale}/articles/$articleSlug"
            params={{ articleSlug: article.slug ?? '' }}
            className="decoration-primary decoration-2 underline-offset-4 outline-none group-hover:underline after:absolute after:inset-0"
          >
            {article.title}
          </Link>
        </Heading>
        {article.excerpt && (
          <p className="mt-3 line-clamp-3 text-pretty text-muted-foreground">{article.excerpt}</p>
        )}
        <TagList tags={article.tags} className="mt-4" />
        <div className="mt-auto flex flex-col gap-3 pt-5">
          <AuthorByline authors={article.authors} />
          <ArticleMeta article={article} />
        </div>
      </div>
    </article>
  )
}

/* The list's lead story: wide cover, the title in display size. */
export function FeaturedArticle({ article }: { article: ArticleSummary }) {
  return (
    <article className="group relative grid items-center gap-8 rounded-2xl lg:grid-cols-12 lg:gap-12 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring has-[a:focus-visible]:ring-offset-4 has-[a:focus-visible]:ring-offset-background">
      <div className="overflow-hidden rounded-2xl lg:col-span-7">
        <CoverImage
          image={article.coverImage}
          title={article.title}
          eager
          sizes="(min-width: 1024px) 42rem, 100vw"
          className="aspect-[16/10] motion-safe:transition-transform motion-safe:duration-500 group-hover:scale-[1.015]"
        />
      </div>
      <div className="lg:col-span-5">
        {article.category && <CategoryBadge className="mb-4">{article.category.name}</CategoryBadge>}
        <h2 className="text-3xl leading-[1.1] font-semibold sm:text-4xl lg:text-5xl">
          <Link
            to="/{-$locale}/articles/$articleSlug"
            params={{ articleSlug: article.slug ?? '' }}
            className="decoration-primary decoration-2 underline-offset-[6px] outline-none group-hover:underline after:absolute after:inset-0"
          >
            {article.title}
          </Link>
        </h2>
        {article.excerpt && <p className="mt-5 max-w-prose text-pretty text-lg text-muted-foreground">{article.excerpt}</p>}
        <TagList tags={article.tags} className="mt-5" />
        <AuthorByline authors={article.authors} className="mt-6" />
        <ArticleMeta article={article} className="mt-3" />
      </div>
    </article>
  )
}
