import * as React from 'react'
import { cn } from '@/lib/utils'
import { getResponsiveImageUrl, getImageSrcSet } from '@/lib/utils/url'
import { altTextOf } from '@/lib/utils/alt-text'
import type { Media as StrapiMedia } from '@/lib/strapi/types'
import { AspectRatio } from '@/components/ui/aspect-ratio'

export interface ImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src' | 'srcSet'> {
  media: StrapiMedia
  aspectRatio?: 'square' | 'video' | 'portrait' | 'auto'
  sizes?: string
  priority?: boolean
  objectFit?: 'contain' | 'cover' | 'fill' | 'none'
  rounded?: 'none' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'full'
  fallback?: React.ReactNode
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

    const imgElement = (
      <img
        ref={ref}
        src={src}
        srcSet={srcSet || undefined}
        sizes={sizes}
        alt={imgAlt}
        loading={priority ? 'eager' : 'lazy'}
        className={cn(
          'w-full h-auto',
          objectFitClasses[objectFit],
          roundedClasses[rounded],
          className
        )}
        {...props}
      />
    )

    // If no aspect ratio is specified, return the image directly
    if (aspectRatio === 'auto') {
      return imgElement
    }

    // Wrap in AspectRatio component for controlled aspect ratios
    return (
      <AspectRatio ratio={aspectRatios[aspectRatio]} className={cn('overflow-hidden', roundedClasses[rounded])}>
        {imgElement}
      </AspectRatio>
    )
  }
)

Image.displayName = 'Image'
