import { Image } from '@/components/generic/image'
import { cn } from '@/lib/utils'
import type { Media as StrapiMedia } from '@/lib/strapi/types'

/** The site's logo from Strapi, or the "Acme" wordmark while there is none. */
export function BrandMark({ logo, className }: { logo?: StrapiMedia | null; className?: string }) {
  if (logo) return <Image media={logo} className={cn('h-8 w-auto', className)} aspectRatio="auto" sizes="12rem" maxWidth={480} />
  return (
    <span className={cn('font-display text-2xl font-semibold leading-none tracking-tight', className)}>
      {/* i18n-ignore: the placeholder brand name */}
      Acme<span className="text-primary">.</span>
    </span>
  )
}
