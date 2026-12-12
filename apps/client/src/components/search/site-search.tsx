/**
 * The header's search: a button (and ⌘K / Ctrl+K anywhere) opening the search
 * dialog (./search-dialog.tsx), whose code loads the first time it opens.
 * Nothing at all when site search is off (FEATURES.search, CMS_FEATURES_SEARCH).
 *
 * Accessibility: the dialog (Radix) traps focus and returns it to the button
 * on close (`returnFocus`).
 */
import { SEARCH_FEATURES } from '@cms/shared'
import { Search } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { useT } from '@/lib/i18n/use-t'
import { cn } from '@/lib/utils'

const SearchDialog = lazy(() => import('./search-dialog').then((module) => ({ default: module.SearchDialog })))

/** ⌘ on Apple keyboards, Ctrl elsewhere; null until mounted (the server cannot know). */
function useModifierLabel() {
  const [label, setLabel] = useState<string | null>(null)
  useEffect(() => {
    setLabel(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl')
  }, [])
  return label
}

/**
 * The header's button, and the ⌘K / Ctrl+K shortcut unless `shortcut` is
 * false (a second button for small screens). Nothing without FEATURES.search.
 */
export function SiteSearch({ className, shortcut = true }: { className?: string; shortcut?: boolean }) {
  const [open, setOpen] = useState(false)
  // Mounted once opened, and kept (its closing animation, its last query).
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    if (open) setLoaded(true)
  }, [open])
  const modifier = useModifierLabel()
  // What had focus when the dialog opened, given back on close.
  const opener = useRef<HTMLElement | null>(null)
  const remember = () => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
  }
  const toggle = (next: boolean) => {
    if (next) remember()
    setOpen(next)
  }
  const t = useT()

  useEffect(() => {
    if (!SEARCH_FEATURES.enabled || !shortcut) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
        event.preventDefault()
        setOpen((value) => {
          if (!value) remember()
          return !value
        })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [shortcut])

  if (!SEARCH_FEATURES.enabled) return null
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        onClick={() => toggle(true)}
        aria-haspopup="dialog"
        aria-keyshortcuts={shortcut ? "Meta+K Control+K" : undefined}
        className={cn(
          'size-10 rounded-full p-0 text-muted-foreground hover:text-foreground md:h-9 md:w-auto md:gap-2 md:border md:border-border md:px-3 md:pr-2',
          className,
        )}
      >
        <Search aria-hidden className="!size-[1.125rem] md:!size-4" />
        {/* The button's name, shown from md up (no aria-label: a name must contain the visible text). */}
        <span className="sr-only text-sm font-normal md:not-sr-only">{t('search.button')}</span>
        {modifier && (
          <span aria-hidden className="hidden items-center gap-0.5 md:inline-flex">
            <Kbd>{modifier}</Kbd>
            <Kbd>K</Kbd>
          </span>
        )}
      </Button>
      {/* The dialog's code (cmdk, the queries) is downloaded the first time it opens. */}
      {loaded && (
        <Suspense fallback={null}>
          <SearchDialog open={open} onOpenChange={toggle} returnFocus={opener} />
        </Suspense>
      )}
    </>
  )
}
