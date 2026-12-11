import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n/use-t'

/** The top of every auth page: a small vermilion eyebrow, the page's h1, one helpful sentence. */
export function AuthHeader({ eyebrow, title, description }: { eyebrow?: string; title: string; description?: ReactNode }) {
  return (
    <header className="space-y-3">
      {eyebrow && (
        <p className="text-primary flex items-center gap-2 text-xs font-semibold tracking-[0.18em] uppercase">
          <span aria-hidden className="bg-primary h-px w-6" />
          {eyebrow}
        </p>
      )}
      <h1 className="text-4xl font-semibold sm:text-[2.75rem] sm:leading-[1.05]">{title}</h1>
      {description && <p className="text-muted-foreground max-w-prose text-pretty">{description}</p>}
    </header>
  )
}

/** A thin rule with a word in the middle, between the main form and the other ways in. */
export function OrDivider({ label, className }: { label?: string; className?: string }) {
  const t = useT()
  label ??= t('auth.or')
  return (
    <div role="separator" aria-label={label} className={cn('flex items-center gap-4', className)}>
      <span className="bg-border h-px flex-1" />
      <span aria-hidden className="text-muted-foreground text-xs font-medium tracking-[0.18em] uppercase">
        {label}
      </span>
      <span className="bg-border h-px flex-1" />
    </div>
  )
}

/** The line at the bottom of an auth page that points to its neighbour ("No account yet? …"). */
export function AuthFooter({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground border-t pt-6 text-sm">{children}</p>
}

/** "Check your inbox": a quiet peach panel in place of a form once it has sent something. */
export function SentNotice({
  icon,
  children,
  onReset,
  resetLabel,
}: {
  icon: ReactNode
  children: ReactNode
  onReset?: () => void
  resetLabel?: string
}) {
  return (
    <div role="status" className="bg-accent/60 border-primary/20 flex gap-4 rounded-xl border p-5 text-sm">
      <span className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-full [&>svg]:size-5">
        {icon}
      </span>
      <div className="space-y-2 pt-0.5">
        <p className="text-muted-foreground text-pretty">{children}</p>
        {onReset && (
          <Button variant="link" className="h-auto p-0" onClick={onReset}>
            {resetLabel}
          </Button>
        )}
      </div>
    </div>
  )
}

/** For links inside auth copy: vermilion, underlined on hover, with a visible focus ring. */
export const authLinkClass =
  'text-primary font-medium underline-offset-4 hover:underline focus-visible:ring-ring rounded-sm focus-visible:ring-2 focus-visible:outline-none'
