import { useState } from 'react'
import { Menu, X } from 'lucide-react'
import { Link as TanStackLink } from '@tanstack/react-router'
import { ContentContainer } from './content-container'
import { AccountLink, useAuthLinkVisible } from '@/components/auth/account-link'
import { Image } from '@/components/generic/image'
import { ButtonLink } from '@/components/links/button-link'
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import type { NavigationItem } from '@/lib/strapi/navigation'
import type { ButtonLinkData as LinksButtonLink, Media as StrapiMedia } from '@/lib/strapi/types'

interface NavbarProps {
  items: NavigationItem[]
  logo?: StrapiMedia | null
  button?: LinksButtonLink | null
}

function NavLink({ item, onClick }: { item: NavigationItem; onClick?: () => void }) {
  const className = 'text-sm font-medium hover:text-primary transition-colors'

  if (item.type === 'WRAPPER') {
    return <span className="text-sm font-medium text-muted-foreground">{item.title}</span>
  }

  if (item.external || item.type === 'EXTERNAL') {
    return (
      <a href={item.path} target="_blank" rel="noopener noreferrer" className={className} onClick={onClick}>
        {item.title}
      </a>
    )
  }

  return (
    <TanStackLink to={item.path} className={className} activeProps={{ className: 'text-primary text-sm font-medium' }} onClick={onClick}>
      {item.title}
    </TanStackLink>
  )
}

export function Navbar({ items, logo, button }: NavbarProps) {
  const [isOpen, setIsOpen] = useState(false)
  const close = () => setIsOpen(false)
  const visibleItems = items.filter((i) => i.menuAttached !== false)
  // A CMS "Sign up" button (/auth/...) only for signed-out visitors, with auth on.
  const buttonVisible = useAuthLinkVisible(button?.url)
  const headerButton = buttonVisible ? button : null

  return (
    <nav className="sticky top-0 z-50 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <ContentContainer>
        <div className="flex h-16 items-center justify-between">
          <div className="flex items-center gap-8">
            {logo && (
              <TanStackLink to="/" className="flex items-center">
                <Image media={logo} className="h-8 w-auto" aspectRatio="auto" />
              </TanStackLink>
            )}
            {visibleItems.length > 0 && (
              <nav className="hidden md:flex items-center gap-6" aria-label="Main navigation">
                {visibleItems.map((item) => (
                  <NavLink key={item.id} item={item} />
                ))}
              </nav>
            )}
          </div>

          <div className="hidden md:flex items-center gap-6">
            <AccountLink />
            {headerButton && <ButtonLink {...headerButton} />}
          </div>

          <Sheet open={isOpen} onOpenChange={setIsOpen}>
            <SheetTrigger asChild className="md:hidden">
              <Button variant="ghost" size="icon" aria-label="Toggle menu">
                {isOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[300px] sm:w-[400px]">
              <nav className="flex flex-col gap-4 mt-8" aria-label="Mobile navigation">
                {visibleItems.map((item) => (
                  <NavLink key={item.id} item={item} onClick={close} />
                ))}
                <div onClick={close}>
                  <AccountLink />
                </div>
                {headerButton && (
                  <div className="mt-4 pt-4 border-t" onClick={close}>
                    <ButtonLink {...headerButton} className="w-full" />
                  </div>
                )}
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </ContentContainer>
    </nav>
  )
}
