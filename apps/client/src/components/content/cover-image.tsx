import { Image, type ImageMedia } from '@/components/generic/image'
import { cn } from '@/lib/utils'
import { altTextOf } from '@/lib/utils/alt-text'

/** A cover as the queries return it; cropped to the slot around its focal point. */
export type CoverMedia = ImageMedia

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
  sizes,
}: {
  image?: CoverMedia | null
  title: string
  className?: string
  /**
   * The page's main image (featured article, detail header): loaded right
   * away with a high fetch priority (its LCP). Otherwise lazy.
   */
  eager?: boolean
  /** The slot's width per breakpoint (`sizes`). */
  sizes?: string
}) {
  if (image?.url) {
    return (
      <Image
        media={image}
        alt={altTextOf(image)}
        priority={eager}
        sizes={sizes}
        objectFit="cover"
        className={cn('rounded-2xl bg-muted', className)}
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
