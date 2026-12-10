import { Link } from '@/components/links/link'
import type { LinkData } from '@/lib/strapi/types'
import { cn } from '@/lib/utils'

/** The head of an articles/events section on a page: title, intro, and "view all" on the right. */
export function ContentHeading({
  title,
  description,
  link,
}: {
  title?: string | null
  description?: string | null
  link?: LinkData | null
}) {
  if (!title && !description && !link) return null
  return (
    <div className="mb-12 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl">
        {title && <h2 className="text-4xl leading-tight font-semibold sm:text-5xl">{title}</h2>}
        {description && <p className="mt-4 text-pretty text-lg text-muted-foreground">{description}</p>}
      </div>
      {link && <Link {...link} className="shrink-0 font-medium" />}
    </div>
  )
}

/** Placeholder blocks while a section's items load. */
export function PreviewSkeleton({
  count,
  className,
  itemClassName,
}: {
  count: number
  className?: string
  itemClassName?: string
}) {
  return (
    <div aria-hidden className={cn('grid grid-cols-1 gap-8', className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={cn('rounded-2xl bg-muted motion-safe:animate-pulse', itemClassName)} />
      ))}
    </div>
  )
}
