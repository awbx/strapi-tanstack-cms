import { Check } from 'lucide-react'
import type { RefObject } from 'react'

import { cn } from '@/lib/utils'

import type { EntryState, SidebarEntry } from './steps'
import type { StepperHandle } from './types'
import { Trans } from '@/lib/i18n/use-t'

interface StepperProgressProps<TId extends string> {
  /** The list's accessible name, e.g. "Profile steps". */
  label: string
  entries: SidebarEntry<TId>[]
  handle: RefObject<StepperHandle<TId> | null>
  /** `vertical` for a sidebar, `horizontal` above the form (labels collapse on small screens). */
  orientation?: 'horizontal' | 'vertical'
  /** For a dark panel (`bg-secondary`). */
  tone?: 'default' | 'inverted'
  className?: string
}

const STATE_TEXT: Record<EntryState, string> = { done: 'completed', active: 'current step', todo: 'not completed', locked: 'locked' }

/**
 * Numbered steps joined by a line: done steps show a check, the current one
 * is ringed (`aria-current="step"`), later ones are muted. Done and reached
 * steps are buttons that jump back to them; the rest are not focusable.
 */
export function StepperProgress<TId extends string>({
  label,
  entries,
  handle,
  orientation = 'horizontal',
  tone = 'default',
  className,
}: StepperProgressProps<TId>) {
  const vertical = orientation === 'vertical'
  const inverted = tone === 'inverted'
  const activeIndex = entries.findIndex((entry) => entry.state === 'active')

  return (
    <nav aria-label={label} className={className}>
      {!vertical && activeIndex >= 0 && (
        <p className={cn('mb-3 text-sm font-medium sm:hidden', inverted ? 'text-secondary-foreground/75' : 'text-muted-foreground')}>
          <Trans
            k="stepper.stepOf"
            values={{
              current: activeIndex + 1,
              total: entries.length,
              label: <span className={inverted ? 'text-secondary-foreground' : 'text-foreground'}>{entries[activeIndex]!.label}</span>,
            }}
          />
        </p>
      )}
      <ol className={cn('flex', vertical ? 'flex-col' : 'items-center')}>
        {entries.map((entry, index) => {
          const interactive = entry.state === 'done' || entry.state === 'todo'
          const last = index === entries.length - 1
          const content = (
            <>
              <Marker state={entry.state} position={index + 1} inverted={inverted} />
              <span
                className={cn(
                  'text-sm',
                  !vertical && 'sr-only sm:not-sr-only',
                  entry.state === 'active' ? 'font-semibold' : 'font-medium',
                  inverted
                    ? entry.state === 'locked' ? 'text-secondary-foreground/50' : 'text-secondary-foreground'
                    : entry.state === 'locked' ? 'text-muted-foreground' : 'text-foreground',
                )}
              >
                {entry.label}
              </span>
              <span className="sr-only">, {STATE_TEXT[entry.state]}</span>
            </>
          )
          const itemClass = cn(
            'focus-visible:ring-ring flex items-center gap-3 rounded-full text-start focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none',
            inverted && 'focus-visible:ring-offset-secondary',
          )
          return (
            <li
              key={entry.id}
              aria-current={entry.state === 'active' ? 'step' : undefined}
              className={cn('flex', vertical ? 'flex-col' : 'min-w-0 flex-1 items-center last:flex-none')}
            >
              {interactive ? (
                <button type="button" className={cn(itemClass, 'group')} onClick={() => handle.current?.jump(entry.id)}>
                  {content}
                </button>
              ) : (
                <div className={itemClass}>{content}</div>
              )}
              {!last && (
                <span
                  aria-hidden
                  className={cn(
                    vertical ? 'ms-[0.9375rem] my-1 h-6 w-px' : 'mx-2 h-px min-w-4 flex-1 sm:mx-3',
                    entry.state === 'done'
                      ? 'bg-primary'
                      : inverted
                        ? 'bg-secondary-foreground/20'
                        : 'bg-border',
                  )}
                />
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function Marker({ state, position, inverted }: { state: EntryState; position: number; inverted: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold tabular-nums transition-colors',
        state === 'done' && 'bg-primary border-primary text-primary-foreground group-hover:bg-primary/90',
        state === 'active' && 'border-primary text-primary ring-primary/20 ring-4',
        state === 'active' && (inverted ? 'bg-secondary' : 'bg-card'),
        (state === 'todo' || state === 'locked') &&
          (inverted ? 'border-secondary-foreground/25 text-secondary-foreground/60' : 'bg-card text-muted-foreground'),
      )}
    >
      {state === 'done' ? <Check className="size-4" strokeWidth={3} /> : position}
    </span>
  )
}
