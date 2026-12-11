import { Fragment } from 'react'

import type { TextSegment } from '@/lib/site-search/schema'
import { cn } from '@/lib/utils'

/** Text with the query's matches marked (`<mark>`); segments are text, never HTML. */
export function Highlight({ segments, className }: { segments: TextSegment[]; className?: string }) {
  return (
    <>
      {segments.map((segment, i) =>
        segment.match ? (
          <mark key={i} className={cn('rounded-[2px] bg-primary/15 text-foreground', className)}>
            {segment.text}
          </mark>
        ) : (
          <Fragment key={i}>{segment.text}</Fragment>
        ),
      )}
    </>
  )
}
