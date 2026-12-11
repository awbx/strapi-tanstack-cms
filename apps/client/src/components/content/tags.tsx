import { Link } from '@tanstack/react-router'

import { useT } from '@/lib/i18n/use-t'
import { cn } from '@/lib/utils'

export interface TagSummary {
  name: string
  slug: string | null
}

/**
 * An article's tags as chips, each linking to the tag's page. On a card it
 * sits above the card's stretched link (`relative z-10`).
 */
export function TagList({ tags, className }: { tags: ReadonlyArray<TagSummary> | null | undefined; className?: string }) {
  const t = useT()
  const list = (tags ?? []).filter((tag): tag is TagSummary & { slug: string } => !!tag.slug && !!tag.name)
  if (list.length === 0) return null
  return (
    <ul aria-label={t('taxonomy.tags')} className={cn('relative z-10 flex flex-wrap gap-2', className)}>
      {list.map((tag) => (
        <li key={tag.slug}>
          <Link
            to="/{-$locale}/tags/$tagSlug"
            params={{ tagSlug: tag.slug }}
            className="inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium text-muted-foreground outline-none hover:border-foreground/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <span aria-hidden className="mr-0.5 text-primary">
              #
            </span>
            {tag.name}
          </Link>
        </li>
      ))}
    </ul>
  )
}
