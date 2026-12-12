import { NEWSLETTER_FEATURES } from '@cms/shared'
import { Link as TanStackLink } from '@tanstack/react-router'
import { useId } from 'react'

import { NewsletterForm } from '@/components/newsletter/lazy-newsletter-form'

import { useAuthLinkVisible } from '@/components/auth/account-link'
import { CookieSettingsButton } from '@/components/consent/consent-controls'
import { ContentContainer } from './content-container'
import { BrandMark } from './brand-mark'
import { cn } from '@/lib/utils'
import { useLocalizeHref } from '@/lib/i18n/queries'
import type { NavigationItem } from '@/lib/strapi/navigation'
import type { Media as StrapiMedia } from '@/lib/strapi/types'
import { useT } from '@/lib/i18n/use-t'

interface FooterProps {
  items: NavigationItem[]
  logo?: StrapiMedia | null
  /** The logo drawn for dark backgrounds (optional); without it the logo shows as a light silhouette. */
  logoDark?: StrapiMedia | null
  smallText?: string | null
  /** A short line under the logo; nothing when absent. */
  tagline?: string | null
  /** The compact newsletter sign-up (Global > footer: newsletterEnabled, title, text). */
  newsletter?: { enabled?: boolean | null; title?: string | null; text?: string | null } | null
}

function FooterNewsletter({ title, text }: { title?: string | null; text?: string | null }) {
  const titleId = useId()
  const t = useT()
  return (
    <section aria-labelledby={titleId} className="mt-8 max-w-md">
      <h2 id={titleId} className="font-sans text-sm font-semibold text-secondary-foreground">
        {title || t('footer.newsletter')}
      </h2>
      {text && <p className="mt-1 text-sm text-secondary-foreground/70">{text}</p>}
      <NewsletterForm source="footer" tone="footer" labelledBy={titleId} className="mt-4" />
    </section>
  )
}

const linkClass =
  'rounded-sm text-secondary-foreground/75 transition-colors hover:text-secondary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-secondary'

function FooterLink({ item, className }: { item: NavigationItem; className?: string }) {
  // Links into /auth/... only for signed-out visitors, with auth on.
  const visible = useAuthLinkVisible(item.type === 'WRAPPER' ? null : item.path)
  const localize = useLocalizeHref()
  if (!visible) return null
  if (item.type === 'WRAPPER') {
    return <span className={cn('text-secondary-foreground/60', className)}>{item.title}</span>
  }

  if (item.external || item.type === 'EXTERNAL') {
    return (
      <a href={item.path} target="_blank" rel="noopener noreferrer" className={cn(linkClass, className)}>
        {item.title}
      </a>
    )
  }

  return (
    <TanStackLink to={localize(item.path)} className={cn(linkClass, className)}>
      {item.title}
    </TanStackLink>
  )
}

export function Footer({ items, logo, logoDark, smallText, tagline, newsletter }: FooterProps) {
  // Top-level items with children become columns; top-level leaf items are flat links
  const columns = items.filter((i) => i.items && i.items.length > 0)
  const flatLinks = items.filter((i) => !i.items || i.items.length === 0)
  const t = useT()

  return (
    <footer className="bg-secondary text-secondary-foreground">
      <ContentContainer className="pt-16 pb-10 md:pt-20">
        <div className="grid gap-12 md:grid-cols-12 md:gap-8">
          {/* Brand column */}
          <div className="md:col-span-5 lg:col-span-6">
            <TanStackLink
              to="/{-$locale}"
              aria-label={t('nav.home')}
              className="-m-1 inline-flex p-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-secondary"
            >
              {/* The band is dark in both themes: the dark logo, or a light silhouette of the paper one. */}
              <BrandMark logo={logo} logoDark={logoDark} onDark className={logo ? undefined : 'text-3xl'} />
            </TanStackLink>
            {tagline && (
              <p className="mt-5 max-w-xs text-pretty font-display text-xl leading-snug text-secondary-foreground/85">
                {tagline}
              </p>
            )}
            {NEWSLETTER_FEATURES.enabled && newsletter?.enabled && <FooterNewsletter title={newsletter.title} text={newsletter.text} />}
          </div>

          {/* Navigation columns (items with children) */}
          {columns.length > 0 && (
            <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7 lg:col-span-6">
              {columns.map((column) => (
                <div key={column.id}>
                  <h2 className="font-sans text-xs font-semibold uppercase tracking-[0.14em] text-secondary-foreground/55">
                    {column.title}
                  </h2>
                  <ul className="mt-5 space-y-3 text-sm">
                    {column.items!.map((child) => (
                      <li key={child.id}>
                        <FooterLink item={child} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Legal line, with the top-level leaf links (privacy, terms...) */}
        <div className="mt-16 flex flex-col gap-4 border-t border-secondary-foreground/15 pt-8 text-sm text-secondary-foreground/60 sm:flex-row sm:items-center sm:justify-between">
          <p>{smallText || t('footer.rights', { year: String(new Date().getFullYear()) })}</p>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {flatLinks.map((item) => (
              <li key={item.id}>
                <FooterLink item={item} />
              </li>
            ))}
            {/* Reopens the cookie dialog (lib/consent); nothing when consent is off. */}
            <li className="empty:hidden">
              <CookieSettingsButton className={linkClass} />
            </li>
          </ul>
        </div>
      </ContentContainer>
    </footer>
  )
}
