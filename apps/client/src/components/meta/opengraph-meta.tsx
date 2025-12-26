/**
 * OpenGraph Meta helper component
 * Generates OpenGraph meta tags for social sharing
 */

export interface OpenGraphConfig {
  title: string
  description: string
  type?: 'website' | 'article' | 'product'
  image?: string
  imageWidth?: number
  imageHeight?: number
  imageAlt?: string
  url?: string
  siteName?: string
}

export interface MetaDescriptor {
  title?: string
  name?: string
  property?: string
  content?: string
  charSet?: string
}

export function generateOpenGraphMeta(config: OpenGraphConfig): MetaDescriptor[] {
  const meta: MetaDescriptor[] = [
    { property: 'og:title', content: config.title },
    { property: 'og:description', content: config.description },
    { property: 'og:type', content: config.type || 'website' },
  ]

  if (config.image) {
    meta.push({ property: 'og:image', content: config.image })

    if (config.imageWidth) {
      meta.push({ property: 'og:image:width', content: String(config.imageWidth) })
    }

    if (config.imageHeight) {
      meta.push({ property: 'og:image:height', content: String(config.imageHeight) })
    }

    if (config.imageAlt) {
      meta.push({ property: 'og:image:alt', content: config.imageAlt })
    }
  }

  if (config.url) {
    meta.push({ property: 'og:url', content: config.url })
  }

  if (config.siteName) {
    meta.push({ property: 'og:site_name', content: config.siteName })
  }

  return meta
}
