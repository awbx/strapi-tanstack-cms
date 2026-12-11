/**
 * The header's search: a button (and ⌘K / Ctrl+K anywhere) opening a dialog
 * with instant results as you type (debounced), in the page's language.
 *
 * Accessibility: the dialog (Radix) traps focus and returns it to the button
 * on close; the input is a combobox over a listbox (cmdk), the arrow keys
 * move the active option (`aria-activedescendant`), Enter opens it, and the
 * last option goes to the full results page. Result counts and states are
 * announced (`role="status"`).
 */
import { SEARCH_FEATURES } from '@cms/shared'
import type { SearchContentType } from '@cms/shared/search'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { ArrowRight, CalendarDays, FileText, Newspaper, Search } from 'lucide-react'
import { createSerializer } from 'nuqs'
import { useEffect, useRef, useState, type RefObject } from 'react'

import { focusMainContent } from '@/components/layout/skip-link'
import { Button } from '@/components/ui/button'
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { useLocale, useLocalizeHref } from '@/lib/i18n/queries'
import { searchQueries } from '@/lib/site-search/queries'
import { SEARCH_INSTANT_SIZE, SEARCH_QUERY_MAX_LENGTH, searchPageParsers, type SearchHit, type SearchResult } from '@/lib/site-search/schema'
import type { Translator } from '@/lib/i18n/translate'
import { cn } from '@/lib/utils'

import { Highlight } from './highlight'
import { useT } from '@/lib/i18n/use-t'

const serialize = createSerializer(searchPageParsers)

export const SEARCH_DEBOUNCE_MS = 200

const TYPE_ICONS: Record<SearchContentType, typeof FileText> = {
  page: FileText,
  article: Newspaper,
  event: CalendarDays,
}

export function useDebouncedValue<T>(value: T, delay: number) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}

/** ⌘ on Apple keyboards, Ctrl elsewhere; null until mounted (the server cannot know). */
function useModifierLabel() {
  const [label, setLabel] = useState<string | null>(null)
  useEffect(() => {
    setLabel(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl')
  }, [])
  return label
}

function statusText(t: Translator, q: string, result: SearchResult | undefined, fetching: boolean) {
  if (!q) return t('search.typeToSearch')
  if (!result) return fetching ? t('search.searching') : ''
  if (!result.ok) return t('search.unavailable')
  if (result.totalHits === 0) return t('search.noResultsFor', { query: result.query })
  return t('search.resultsFor', { count: result.totalHits, query: result.query })
}

function HitOption({ hit, onSelect }: { hit: SearchHit; onSelect: () => void }) {
  const Icon = TYPE_ICONS[hit.type]
  const t = useT()
  return (
    <CommandItem value={hit.id} onSelect={onSelect} className="items-start gap-3 rounded-lg px-3 py-2.5">
      <Icon aria-hidden className="mt-0.5 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          <Highlight segments={hit.titleSegments} />
        </p>
        {hit.snippet.length > 0 && (
          <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
            <Highlight segments={hit.snippet} />
          </p>
        )}
      </div>
      <span className="mt-0.5 shrink-0 text-xs text-muted-foreground">{t(`search.type.${hit.type}`)}</span>
    </CommandItem>
  )
}

const ALL_RESULTS = '__all-results'

/**
 * The dialog itself (controlled), exported for the tests. On close, focus goes
 * back to `returnFocus` (what had it when the dialog opened: the button, or
 * the page under ⌘K), or to the new page's content after opening a result.
 */
export function SearchDialog({
  open,
  onOpenChange,
  returnFocus,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  returnFocus?: RefObject<HTMLElement | null>
}) {
  const [query, setQuery] = useState('')
  const q = useDebouncedValue(query.trim(), SEARCH_DEBOUNCE_MS)
  const { locale } = useLocale()
  const localize = useLocalizeHref()
  const navigate = useNavigate()
  const t = useT()
  const { data: result, isFetching } = useQuery({
    ...searchQueries.results({ q, locale, pageSize: SEARCH_INSTANT_SIZE }),
    enabled: open && !!q,
    placeholderData: keepPreviousData,
  })
  const current = q ? result : undefined
  const hits = current?.ok ? current.hits : []
  const allHref = localize(serialize('/search', { q: q || null }))
  // The active option: a new list of results starts on its first hit (cmdk
  // would keep "See all results", the only option while the first answer loads).
  const [active, setActive] = useState(ALL_RESULTS)
  const firstHit = hits[0]?.id ?? ALL_RESULTS
  const [listFor, setListFor] = useState(firstHit)
  if (listFor !== firstHit) {
    setListFor(firstHit)
    setActive(firstHit)
  }

  const navigated = useRef(false)
  const go = (href: string) => {
    navigated.current = true
    onOpenChange(false)
    void navigate({ to: href })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // Radix gives focus back to a Dialog.Trigger only, and this dialog has none.
        onCloseAutoFocus={(event) => {
          const target = returnFocus?.current
          if (navigated.current) {
            navigated.current = false
            if (focusMainContent()) event.preventDefault()
          } else if (target?.isConnected) {
            event.preventDefault()
            target.focus()
          }
        }}
        className="top-[10vh] max-h-[80vh] translate-y-0 gap-0 overflow-hidden p-0 data-[state=closed]:slide-out-to-top-[2%] data-[state=open]:slide-in-from-top-[2%] sm:max-w-xl sm:rounded-2xl">
        <DialogTitle className="sr-only">{t('search.label')}</DialogTitle>
        <DialogDescription className="sr-only">{t('search.help')}</DialogDescription>
        <Command shouldFilter={false} loop value={active} onValueChange={setActive} label={t('search.label')} className="rounded-none bg-background">
          <CommandInput
            value={query}
            onValueChange={(value) => setQuery(value.slice(0, SEARCH_QUERY_MAX_LENGTH))}
            placeholder={t('search.placeholder')}
            maxLength={SEARCH_QUERY_MAX_LENGTH}
            className="h-14 pr-12 text-base"
          />
          <p role="status" aria-live="polite" className="border-b px-4 py-2 text-xs text-muted-foreground empty:hidden">
            {statusText(t, q, current, isFetching)}
          </p>
          <CommandList className={cn('max-h-[min(60vh,26rem)] p-2', !q && 'hidden')}>
            {hits.length > 0 && (
              <CommandGroup heading={t('search.heading')} className="p-0">
                {hits.map((hit) => (
                  <HitOption key={hit.id} hit={hit} onSelect={() => go(hit.url)} />
                ))}
              </CommandGroup>
            )}
            {q && current?.ok !== false && (
              <CommandGroup className="p-0">
                <CommandItem value={ALL_RESULTS} onSelect={() => go(allHref)} className="gap-3 rounded-lg px-3 py-2.5 font-medium">
                  <ArrowRight aria-hidden />
                  <span className="truncate">{t('search.seeAll', { query: q })}</span>
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

/**
 * The header's button, and the ⌘K / Ctrl+K shortcut unless `shortcut` is
 * false (a second button for small screens). Nothing without FEATURES.search.
 */
export function SiteSearch({ className, shortcut = true }: { className?: string; shortcut?: boolean }) {
  const [open, setOpen] = useState(false)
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
      <SearchDialog open={open} onOpenChange={toggle} returnFocus={opener} />
    </>
  )
}
