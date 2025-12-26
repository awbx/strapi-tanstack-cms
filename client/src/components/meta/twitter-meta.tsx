/**
 * Twitter Card Meta helper component
 * Generates Twitter Card meta tags for Twitter sharing
 */

export interface TwitterCardConfig {
  title: string
  description: string
  card?: 'summary' | 'summary_large_image' | 'app' | 'player'
  image?: string
  imageAlt?: string
  site?: string
  creator?: string
}

export interface MetaDescriptor {
  title?: string
  name?: string
  property?: string
  content?: string
  charSet?: string
}

export function generateTwitterMeta(config: TwitterCardConfig): MetaDescriptor[] {
  const meta: MetaDescriptor[] = [
    { name: 'twitter:card', content: config.card || 'summary' },
    { name: 'twitter:title', content: config.title },
    { name: 'twitter:description', content: config.description },
  ]

  if (config.image) {
    meta.push({ name: 'twitter:image', content: config.image })

    if (config.imageAlt) {
      meta.push({ name: 'twitter:image:alt', content: config.imageAlt })
    }
  }

  if (config.site) {
    meta.push({ name: 'twitter:site', content: config.site })
  }

  if (config.creator) {
    meta.push({ name: 'twitter:creator', content: config.creator })
  }

  return meta
}
