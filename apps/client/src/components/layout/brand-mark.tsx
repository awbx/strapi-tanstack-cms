import { Image } from '@/components/generic/image'
import { cn } from '@/lib/utils'
import type { Media as StrapiMedia } from '@/lib/strapi/types'

/**
 * The site's logo from Strapi, or the "Acme" wordmark while there is none.
 *
 * In the dark theme: `logoDark` (Navbar, "Logo dark" in Strapi) when there is
 * one; otherwise the logo drawn for paper shows as a light silhouette, so a
 * dark wordmark never disappears on the dark page. Both images are in the
 * HTML and CSS picks one (the server does not know the theme).
 * `onDark`: the logo sits on a dark band in both themes (the footer).
 */
export function BrandMark({
  logo,
  logoDark,
  onDark = false,
  className,
}: {
  logo?: StrapiMedia | null
  logoDark?: StrapiMedia | null
  onDark?: boolean
  className?: string
}) {
  if (logo) {
    const image = (media: StrapiMedia, extra: string) => (
      <Image media={media} className={cn('h-8 w-auto', extra, className)} aspectRatio="auto" sizes="12rem" maxWidth={480} />
    )
    if (onDark) return logoDark ? image(logoDark, '') : image(logo, 'brightness-0 invert')
    if (logoDark) {
      return (
        <>
          {image(logo, 'dark:hidden')}
          {image(logoDark, 'hidden dark:block')}
        </>
      )
    }
    return image(logo, 'dark:brightness-0 dark:invert')
  }
  return (
    <span className={cn('font-display text-2xl font-semibold leading-none tracking-tight', className)}>
      {/* i18n-ignore: the placeholder brand name */}
      Acme<span className="text-primary">.</span>
    </span>
  )
}
