import { cn } from '@/lib/utils'
import { normalizeStrapiUrl } from '@/lib/utils/url'
import { altTextOf } from '@/lib/utils/alt-text'

export interface CoverMedia {
  url: string
  alternativeText?: string | null
  name?: string | null
  width?: number | null
  height?: number | null
}

/*
 * An article's or event's cover. Without an image (covers are optional in
 * Strapi) it draws a quiet peach panel with the title's first letter, so a
 * list of covers keeps its rhythm instead of collapsing.
 */
export function CoverImage({
  image,
  title,
  className,
  eager,
}: {
  image?: CoverMedia | null
  title: string
  className?: string
  /** Above the fold (featured article, detail header): load it right away. */
  eager?: boolean
}) {
  if (image?.url) {
    return (
      <img
        src={normalizeStrapiUrl(image.url)}
        alt={altTextOf(image)}
        width={image.width ?? undefined}
        height={image.height ?? undefined}
        loading={eager ? 'eager' : 'lazy'}
        className={cn('w-full rounded-2xl bg-muted object-cover', className)}
      />
    )
  }
  return (
    <div
      aria-hidden
      className={cn(
        'relative isolate flex w-full items-end overflow-hidden rounded-2xl bg-accent',
        className,
      )}
    >
      <div className="absolute -right-10 -top-10 -z-10 size-48 rounded-full bg-primary/15 blur-2xl" />
      <span className="px-6 pb-2 font-display text-[7rem] leading-none font-semibold tracking-tighter text-primary/80 sm:text-[9rem]">
        {title.trim().charAt(0)}
      </span>
    </div>
  )
}
