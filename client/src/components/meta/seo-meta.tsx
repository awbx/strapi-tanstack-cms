/**
 * SEO Meta helper component
 * Generates SEO-specific meta tags for TanStack Router
 */

export interface SEOMetaConfig {
  title: string
  description: string
  canonical?: string
  keywords?: string[]
  noindex?: boolean
  nofollow?: boolean
}

export interface MetaDescriptor {
  title?: string
  name?: string
  property?: string
  content?: string
  charSet?: string
}

export function generateSEOMeta(config: SEOMetaConfig): MetaDescriptor[] {
  const meta: MetaDescriptor[] = [
    { title: config.title },
    { name: 'description', content: config.description },
  ]

  if (config.keywords && config.keywords.length > 0) {
    meta.push({ name: 'keywords', content: config.keywords.join(', ') })
  }

  if (config.canonical) {
    meta.push({ property: 'canonical', content: config.canonical })
  }

  if (config.noindex || config.nofollow) {
    const robotsContent = [config.noindex && 'noindex', config.nofollow && 'nofollow']
      .filter(Boolean)
      .join(', ')
    meta.push({ name: 'robots', content: robotsContent })
  }

  return meta
}
