import { Link as TanStackLink } from '@tanstack/react-router'

import { useAuthLinkVisible } from '@/components/auth/account-link'
import { ContentContainer } from './content-container'
import { Image } from '@/components/generic/image'
import { Text } from '@/components/generic/text'
import { Divider } from '@/components/generic/divider'
import type { NavigationItem } from '@/lib/strapi/navigation'
import type { Media as StrapiMedia } from '@/lib/strapi/types'

interface FooterProps {
  items: NavigationItem[]
  logo?: StrapiMedia | null
  smallText?: string | null
}

function FooterLink({ item }: { item: NavigationItem }) {
  // Links into /auth/... only for signed-out visitors, with auth on.
  const visible = useAuthLinkVisible(item.type === 'WRAPPER' ? null : item.path)
  if (!visible) return null
  if (item.type === 'WRAPPER') {
    return <span className="text-sm text-muted-foreground">{item.title}</span>
  }

  const className = 'text-sm text-muted-foreground hover:text-foreground transition-colors'

  if (item.external || item.type === 'EXTERNAL') {
    return (
      <a href={item.path} target="_blank" rel="noopener noreferrer" className={className}>
        {item.title}
      </a>
    )
  }

  return (
    <TanStackLink to={item.path} className={className}>
      {item.title}
    </TanStackLink>
  )
}

export function Footer({ items, logo, smallText }: FooterProps) {
  // Top-level items with children become columns; top-level leaf items are flat links
  const columns = items.filter((i) => i.items && i.items.length > 0)
  const flatLinks = items.filter((i) => !i.items || i.items.length === 0)

  return (
    <footer className="border-t bg-muted/50">
      <ContentContainer className="py-12 md:py-16">
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-8">
          {/* Brand column */}
          <div className="col-span-2">
            {logo && (
              <div className="mb-4">
                <Image media={logo} className="h-8 w-auto" aspectRatio="auto" />
              </div>
            )}
            {smallText && <Text variant="muted">{smallText}</Text>}
            {flatLinks.length > 0 && (
              <ul className="mt-4 space-y-2">
                {flatLinks.map((item) => (
                  <li key={item.id}>
                    <FooterLink item={item} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Navigation columns (items with children) */}
          {columns.map((column) => (
            <div key={column.id} className="col-span-1">
              <p className="text-sm font-semibold mb-3">{column.title}</p>
              <ul className="space-y-2">
                {column.items!.map((child) => (
                  <li key={child.id}>
                    <FooterLink item={child} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <Divider spacing="lg" className="mt-8" />

        <div className="flex justify-center">
          <Text variant="muted" className="text-xs text-center">
            © {new Date().getFullYear()} All rights reserved.
          </Text>
        </div>
      </ContentContainer>
    </footer>
  )
}
