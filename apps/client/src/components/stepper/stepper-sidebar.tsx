import { Check, Lock } from 'lucide-react'
import type { RefObject } from 'react'

import { cn } from '@/lib/utils'

import type { EntryState, SidebarEntry } from './steps'
import type { StepperHandle } from './types'

interface StepperSidebarProps<TId extends string> {
  title: string
  entries: SidebarEntry<TId>[]
  handle: RefObject<StepperHandle<TId> | null>
}

/** The step list: done and reachable steps can be jumped to, later ones are locked. */
export function StepperSidebar<TId extends string>({ title, entries, handle }: StepperSidebarProps<TId>) {
  return (
    <nav aria-label={title} className="flex flex-col gap-1">
      <p className="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase">{title}</p>
      {entries.map((entry, index) => {
        const interactive = entry.state !== 'active' && entry.state !== 'locked'
        return (
          <button
            key={entry.id}
            type="button"
            disabled={!interactive}
            aria-current={entry.state === 'active' ? 'step' : undefined}
            onClick={() => handle.current?.jump(entry.id)}
            className={cn(
              'focus-visible:ring-ring flex w-full items-center gap-3 rounded-md px-3 py-2 text-start text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none',
              entry.state === 'active' && 'bg-primary/10 text-primary font-medium',
              interactive && 'hover:bg-accent',
              entry.state === 'locked' && 'text-muted-foreground cursor-not-allowed',
            )}
          >
            <Marker state={entry.state} position={index + 1} />
            {entry.label}
          </button>
        )
      })}
    </nav>
  )
}

function Marker({ state, position }: { state: EntryState; position: number }) {
  return (
    <span
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs',
        state === 'done' && 'bg-primary text-primary-foreground border-primary',
        state === 'active' && 'border-primary text-primary',
      )}
    >
      {state === 'done' ? <Check className="size-3.5" /> : state === 'locked' ? <Lock className="size-3" /> : position}
    </span>
  )
}
