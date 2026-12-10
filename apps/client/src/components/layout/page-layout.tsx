import * as React from 'react'
import { cn } from '@/lib/utils'

export interface PageLayoutProps {
  children: React.ReactNode
  navbar?: React.ReactNode
  footer?: React.ReactNode
  banner?: React.ReactNode
  className?: string
}

export const PageLayout = React.forwardRef<HTMLDivElement, PageLayoutProps>(
  ({ children, navbar, footer, banner, className }, ref) => {
    return (
      <div ref={ref} className={cn('flex min-h-screen flex-col', className)}>
        {/* One banner landmark per page: the site header. */}
        {banner && <div aria-label="Announcement">{banner}</div>}

        {navbar && (
          <header role="banner" aria-label="Site header">
            {navbar}
          </header>
        )}

        <main id="main-content" role="main" className="flex-1">
          {children}
        </main>

        {footer && (
          <footer role="contentinfo" aria-label="Site footer">
            {footer}
          </footer>
        )}
      </div>
    )
  }
)

PageLayout.displayName = 'PageLayout'
