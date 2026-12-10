/**
 * The newsletter's own pages (confirmed, unsubscribe, unsubscribed, link
 * errors): an icon, a heading, a line of text and an action, centred.
 */
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { ContentContainer } from '@/components/layout/content-container'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function NewsletterStatus({
  icon,
  title,
  children,
  action,
  tone = 'default',
}: {
  icon: ReactNode
  title: string
  children?: ReactNode
  action?: ReactNode
  tone?: 'default' | 'error'
}) {
  return (
    <ContentContainer className="py-20 sm:py-28">
      <div className="mx-auto flex max-w-lg flex-col items-center gap-5 text-center">
        <span
          aria-hidden
          className={cn(
            'flex size-14 items-center justify-center rounded-full [&_svg]:size-7',
            tone === 'error' ? 'bg-destructive/10 text-destructive' : 'bg-primary/10 text-primary',
          )}
        >
          {icon}
        </span>
        <h1 className="font-display text-3xl font-semibold text-balance sm:text-4xl">{title}</h1>
        {children}
        {action}
      </div>
    </ContentContainer>
  )
}

/** "Back to the home page", in the page's language. */
export function HomeButton({ label }: { label: string }) {
  return (
    <Button asChild variant="outline" size="lg">
      <Link to="/{-$locale}">{label}</Link>
    </Button>
  )
}

/** The newsletter pages are never indexed (and links carry tokens). */
export const NOINDEX = [{ name: 'robots', content: 'noindex' }]
