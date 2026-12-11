/**
 * Pagination and category filter for the content lists. State lives in the
 * URL (nuqs, in the route); these render real links (`href`) so the pages are
 * crawlable, and navigate client-side through `onSelect`.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type * as React from 'react'

import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n/use-t'

function NavLink({
  href,
  active,
  onSelect,
  className,
  children,
  ...props
}: {
  href: string
  active?: boolean
  onSelect: () => void
  className?: string
  children: React.ReactNode
} & Pick<React.ComponentProps<'a'>, 'aria-label' | 'rel'>) {
  return (
    <a
      href={href}
      aria-current={active ? 'page' : undefined}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
        event.preventDefault()
        onSelect()
      }}
      className={cn(
        'inline-flex items-center justify-center rounded-full text-sm font-medium transition-colors outline-none',
        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        className,
      )}
      {...props}
    >
      {children}
    </a>
  )
}

const pageClasses = 'size-10 tabular-nums'

/** Which page numbers to show: first, last, and the current one with its neighbours. */
function pageItems(page: number, pageCount: number): Array<number | 'gap'> {
  const shown = new Set([1, pageCount, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pageCount))
  const items: Array<number | 'gap'> = []
  let previous = 0
  for (const n of [...shown].sort((a, b) => a - b)) {
    if (n - previous > 1) items.push('gap')
    items.push(n)
    previous = n
  }
  return items
}

export function ListPagination({
  page,
  pageCount,
  hrefFor,
  onSelect,
}: {
  page: number
  pageCount: number
  hrefFor: (page: number) => string
  onSelect: (page: number) => void
}) {
  const t = useT()
  if (pageCount <= 1) return null
  const step = 'h-10 gap-1.5 px-4 text-muted-foreground hover:bg-muted hover:text-foreground'
  return (
    <nav aria-label={t('lists.pagination')} className="mt-16 flex items-center justify-between gap-4 border-t pt-8">
      {page > 1 ? (
        <NavLink href={hrefFor(page - 1)} rel="prev" onSelect={() => onSelect(page - 1)} className={step}>
          <ChevronLeft aria-hidden className="size-4" />
          <span>{t('common.previous')}</span>
        </NavLink>
      ) : (
        <span />
      )}
      <ol className="flex flex-wrap items-center justify-center gap-1">
        {pageItems(page, pageCount).map((n, i) =>
          n === 'gap' ? (
            <li key={`gap-${i}`} aria-hidden className={cn(pageClasses, 'grid place-items-center text-muted-foreground')}>
              …
            </li>
          ) : (
            <li key={n}>
              <NavLink
                href={hrefFor(n)}
                active={n === page}
                aria-label={t('lists.page', { page: n })}
                onSelect={() => onSelect(n)}
                className={cn(
                  pageClasses,
                  n === page ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {n}
              </NavLink>
            </li>
          ),
        )}
      </ol>
      {page < pageCount ? (
        <NavLink href={hrefFor(page + 1)} rel="next" onSelect={() => onSelect(page + 1)} className={step}>
          <span>{t('common.next')}</span>
          <ChevronRight aria-hidden className="size-4" />
        </NavLink>
      ) : (
        <span />
      )}
    </nav>
  )
}

export function CategoryFilter({
  categories,
  value,
  hrefFor,
  onSelect,
}: {
  categories: ReadonlyArray<{ name: string; slug: string | null }>
  value: string | null
  hrefFor: (category: string | null) => string
  onSelect: (category: string | null) => void
}) {
  const withSlug = categories.filter((c): c is { name: string; slug: string } => !!c.slug)
  const t = useT()
  if (withSlug.length === 0) return null
  const pill = (active: boolean) =>
    cn(
      'h-9 shrink-0 border px-4',
      active
        ? 'border-foreground bg-foreground text-background'
        : 'border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground',
    )
  return (
    // Scrolls sideways on narrow screens rather than wrapping into a wall of pills.
    <nav aria-label={t('lists.categories')} className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex gap-2 py-1 sm:flex-wrap">
        <li>
          <NavLink href={hrefFor(null)} active={value === null} onSelect={() => onSelect(null)} className={pill(value === null)}>
            {t('common.all')}
          </NavLink>
        </li>
        {withSlug.map((category) => (
          <li key={category.slug}>
            <NavLink
              href={hrefFor(category.slug)}
              active={value === category.slug}
              onSelect={() => onSelect(category.slug)}
              className={pill(value === category.slug)}
            >
              {category.name}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
