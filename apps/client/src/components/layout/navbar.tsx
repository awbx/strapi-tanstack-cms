import { useEffect, useState } from 'react'
import { Menu } from 'lucide-react'
import { Link as TanStackLink } from '@tanstack/react-router'
import { ContentContainer } from './content-container'
import { BrandMark } from './brand-mark'
import { AccountLink, useAuthLinkVisible } from '@/components/auth/account-link'
import { LanguageSwitch } from '@/components/i18n/language-switch'
import { ThemeSegmented, ThemeSwitch } from '@/components/theme/theme-switch'
import { SiteSearch } from '@/components/search/search-dialog'
import { RequestsLink } from '@/features/workflow-example/components/links' // workflow-example
import { ButtonLink } from '@/components/links/button-link'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useLocalizeHref } from '@/lib/i18n/queries'
import type { NavigationItem } from '@/lib/strapi/navigation'
import type { ButtonLinkData as LinksButtonLink, Media as StrapiMedia } from '@/lib/strapi/types'
import { useT } from '@/lib/i18n/use-t'

interface NavbarProps {
  items: NavigationItem[]
  logo?: StrapiMedia | null
  /** The logo drawn for the dark theme (optional). */
  logoDark?: StrapiMedia | null
  button?: LinksButtonLink | null
}

const focusRing =
  'rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'

// The router marks the current page's link data-status="active" (and aria-current).
const linkStyles = {
  bar: cn(
    'relative py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
    'after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-primary motion-safe:after:transition-transform',
    'data-[status=active]:text-primary data-[status=active]:after:scale-x-100',
    focusRing,
  ),
  sheet: cn(
    'flex items-center justify-between border-b border-border/70 py-4 font-display text-2xl font-medium tracking-tight transition-colors hover:text-primary',
    'data-[status=active]:text-primary',
    focusRing,
    // Square ends for the row's hairline; the focus ring follows.
    'rounded-none',
  ),
}

function NavLink({ item, variant, onClick }: { item: NavigationItem; variant: keyof typeof linkStyles; onClick?: () => void }) {
  const className = linkStyles[variant]
  // Menu paths are unprefixed in Strapi: /about → /fr/about on a French page.
  const localize = useLocalizeHref()

  if (item.type === 'WRAPPER') {
    return <span className={cn(className, 'pointer-events-none text-muted-foreground')}>{item.title}</span>
  }

  if (item.external || item.type === 'EXTERNAL') {
    return (
      <a href={item.path} target="_blank" rel="noopener noreferrer" className={className} onClick={onClick}>
        {item.title}
      </a>
    )
  }

  return (
    // The home link is active on "/" only, not on every page under it.
    <TanStackLink to={localize(item.path)} activeOptions={{ exact: item.path === '/' }} className={className} onClick={onClick}>
      {item.title}
    </TanStackLink>
  )
}

/** Whether the page has scrolled past the top: the bar gets its paper and border. */
function useScrolled() {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 8)
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])
  return scrolled
}

export function Navbar({ items, logo, logoDark, button }: NavbarProps) {
  const [isOpen, setIsOpen] = useState(false)
  const scrolled = useScrolled()
  const close = () => setIsOpen(false)
  const visibleItems = items.filter((i) => i.menuAttached !== false)
  // A CMS "Sign up" button (/auth/...) only for signed-out visitors, with auth on.
  const buttonVisible = useAuthLinkVisible(button?.url)
  const headerButton = buttonVisible ? button : null
  const t = useT()

  return (
    <header
      className={cn(
        'sticky top-0 z-50 border-b motion-safe:transition-[background-color,border-color,box-shadow] motion-safe:duration-300',
        scrolled
          ? 'border-border bg-background/90 shadow-sm shadow-foreground/[0.03] backdrop-blur-md'
          : 'border-transparent bg-background',
      )}
    >
      <ContentContainer>
        <div className="flex h-16 items-center justify-between gap-6 md:h-[4.5rem]">
          <div className="flex items-center gap-10">
            <TanStackLink to="/{-$locale}" className={cn('-m-1 flex items-center p-1', focusRing)} aria-label={t('nav.home')}>
              <BrandMark logo={logo} logoDark={logoDark} />
            </TanStackLink>
            {visibleItems.length > 0 && (
              <nav className="hidden items-center gap-7 md:flex" aria-label={t('nav.main')}>
                {visibleItems.map((item) => (
                  <NavLink key={item.id} item={item} variant="bar" />
                ))}
              </nav>
            )}
          </div>

          <div className="hidden items-center gap-2 md:flex">
            {/* Site search (FEATURES.search): the button, and ⌘K / Ctrl+K at every width. */}
            <SiteSearch />
            <LanguageSwitch />
            <ThemeSwitch />
            <RequestsLink />
            <AccountLink />
            {headerButton && <ButtonLink {...headerButton} size="sm" />}
          </div>

          <SiteSearch className="-mr-3 ml-auto md:hidden" shortcut={false} />
          <Sheet open={isOpen} onOpenChange={setIsOpen}>
            <SheetTrigger asChild className="md:hidden">
              <Button variant="ghost" size="icon" aria-label={t('nav.openMenu')} className="-mr-2">
                <Menu className="!size-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="flex w-full flex-col p-0 sm:max-w-sm">
              <div className="flex h-16 items-center border-b px-6">
                <SheetTitle asChild>
                  <TanStackLink to="/{-$locale}" onClick={close} className={cn('-m-1 p-1', focusRing)} aria-label={t('nav.home')}>
                    <BrandMark logo={logo} logoDark={logoDark} />
                  </TanStackLink>
                </SheetTitle>
              </div>
              <nav className="flex flex-1 flex-col overflow-y-auto px-6 pt-2" aria-label={t('nav.mobile')}>
                {visibleItems.map((item) => (
                  <NavLink key={item.id} item={item} variant="sheet" onClick={close} />
                ))}
              </nav>
              <div className="flex flex-col gap-3 border-t bg-muted/60 px-6 py-6">
                <div className="flex items-center empty:hidden">
                  <LanguageSwitch align="start" className="-ml-3" onNavigate={close} />
                </div>
                <ThemeSegmented />
                <div onClick={close}>
                  <RequestsLink
                    className={cn(
                      focusRing,
                      'flex h-12 w-full items-center justify-center rounded-full border border-foreground/15 bg-background text-base font-semibold transition-colors hover:bg-accent hover:text-accent-foreground',
                    )}
                  />
                </div>
                <div onClick={close}>
                  <AccountLink
                    className={cn(
                      focusRing,
                      'flex h-12 w-full items-center justify-center rounded-full border border-foreground/15 bg-background text-base font-semibold transition-colors hover:bg-accent hover:text-accent-foreground',
                    )}
                  />
                </div>
                {headerButton && (
                  <div onClick={close}>
                    <ButtonLink {...headerButton} size="lg" className="w-full" />
                  </div>
                )}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </ContentContainer>
    </header>
  )
}
