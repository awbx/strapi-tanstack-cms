import { Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import type * as React from 'react'

/** The way back from a detail page to its list. */
export function BackLink({ to, children }: { to: '/articles' | '/events'; children: React.ReactNode }) {
  return (
    <Link
      to={to}
      className="group inline-flex items-center gap-2 rounded-md text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <ArrowLeft aria-hidden className="size-4 motion-safe:transition-transform group-hover:-translate-x-0.5" />
      {children}
    </Link>
  )
}
