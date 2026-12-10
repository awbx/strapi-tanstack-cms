import type * as React from 'react'

import { cn } from '@/lib/utils'

/** A content category, in the accent (peach) tone. */
export function CategoryBadge({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground',
        className,
      )}
    >
      {children}
    </span>
  )
}
