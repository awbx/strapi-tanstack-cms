import * as React from 'react'
import { cn } from '@/lib/utils'
import { getResponsiveImageUrl, getImageSrcSet } from '@/lib/utils/url'
import { altTextOf } from '@/lib/utils/alt-text'
import { focalObjectPosition } from '@/lib/images/focal-point'
import { pictureSources } from '@/lib/images/sources'
import { AspectRatio } from '@/components/ui/aspect-ratio'

/**
 * The upload fields `<Image>` reads; any populate of a media field returns
 * them (`Media` in lib/strapi/types is one). Only `url` is required.
 */
export interface ImageMedia {
  url: string
  alternativeText?: string | null
  /** The file name, when the query returns it (never used as alt text). */
  name?: string | null
  width?: number | null
  height?: number | null
  mime?: string | null
  formats?: Partial<Record<string, { url: string; width: number }>> | null
  /** `{ x, y }` in percent, from the Media Library's focal point; kept in view when cropped. */
  focalPoint?: unknown
  updatedAt?: string | null
}

export interface ImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src' | 'srcSet'> {
  media: ImageMedia
  aspectRatio?: 'square' | 'video' | 'portrait' | 'auto'
  /** The slot's width per breakpoint (the `sizes` attribute): the browser picks the file from it. */
  sizes?: string
  /**
   * The page's largest image above the fold (its LCP): loaded right away with
   * a high fetch priority. Everything else is lazy.
   */
  priority?: boolean
  objectFit?: 'contain' | 'cover' | 'fill' | 'none'
  rounded?: 'none' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'full'
  fallback?: React.ReactNode
  /** The widest variant worth offering (a small slot: logos, thumbnails). */
  maxWidth?: number
}

const aspectRatios = {
  square: 1,
  video: 16 / 9,
  portrait: 3 / 4,
  auto: undefined,
}

const objectFitClasses = {
  contain: 'object-contain',
  cover: 'object-cover',
  fill: 'object-fill',
  none: 'object-none',
}

const roundedClasses = {
  none: '',
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
  full: 'rounded-full',
}

/**
 * An uploaded image (README "Images"): a `<picture>` with AVIF and WebP
 * sources made by `/api/image`, and Strapi's own file (and its small, medium,
 * large copies) as the `<img>` every browser can show. Width and height come
 * from the file, so the page does not shift while it loads. Cropped
 * (`objectFit="cover"`), the editor's focal point stays in view.
 */
export const Image = React.forwardRef<HTMLImageElement, ImageProps>(
  (
    {
      media,
      aspectRatio = 'auto',
      sizes,
      priority = false,
      objectFit = 'cover',
      rounded = 'none',
      className,
      alt,
      fallback,
      maxWidth,
      style,
      ...props
    },
    ref
  ) => {
    if (!media || !media.url) {
      if (fallback) return <>{fallback}</>
      return null
    }

    const src = getResponsiveImageUrl(media, 'large')
    const srcSet = getImageSrcSet(media)
    // The editor's alternative text, else decorative (alt=""): never the file name.
    const imgAlt = altTextOf(media, alt)
    const sources = pictureSources(media, { maxWidth })
    const objectPosition = objectFit === 'cover' ? focalObjectPosition(media.focalPoint) : undefined

    const imgElement = (
      <img
        ref={ref}
        src={src}
        srcSet={srcSet || undefined}
        sizes={sizes}
        alt={imgAlt}
        width={media.width ?? undefined}
        height={media.height ?? undefined}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : undefined}
        decoding={priority ? undefined : 'async'}
        className={cn(
          'w-full h-auto',
          objectFitClasses[objectFit],
          roundedClasses[rounded],
          className
        )}
        style={objectPosition ? { objectPosition, ...style } : style}
        {...props}
      />
    )

    // `contents`: the <picture> adds no box, the <img> lays out as before.
    const picture =
      sources.length > 0 ? (
        <picture className="contents">
          {sources.map((source) => (
            <source key={source.type} type={source.type} srcSet={source.srcSet} sizes={sizes} />
          ))}
          {imgElement}
        </picture>
      ) : (
        imgElement
      )

    // If no aspect ratio is specified, return the image directly
    if (aspectRatio === 'auto') {
      return picture
    }

    // Wrap in AspectRatio component for controlled aspect ratios
    return (
      <AspectRatio ratio={aspectRatios[aspectRatio]} className={cn('overflow-hidden', roundedClasses[rounded])}>
        {picture}
      </AspectRatio>
    )
  }
)

Image.displayName = 'Image'
