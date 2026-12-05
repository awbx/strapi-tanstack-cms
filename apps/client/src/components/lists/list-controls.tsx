/**
 * Pagination and category filter for the content lists. State lives in the
 * URL (nuqs, in the route); these render real links (`href`) so the pages are
 * crawlable, and navigate client-side through `onSelect`.
 */
import type * as React from 'react'

import { cn } from '@/lib/utils'

function NavLink({
  href,
  active,
  onSelect,
  children,
}: {
  href: string
  active?: boolean
  onSelect: () => void
  children: React.ReactNode
}) {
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
        'rounded-md border px-3 py-1 text-sm transition-colors',
        active ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-accent',
      )}
    >
      {children}
    </a>
  )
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
  if (pageCount <= 1) return null
  return (
    <nav aria-label="Pagination" className="mt-12 flex flex-wrap justify-center gap-2">
      {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
        <NavLink key={n} href={hrefFor(n)} active={n === page} onSelect={() => onSelect(n)}>
          {n}
        </NavLink>
      ))}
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
  if (withSlug.length === 0) return null
  return (
    <nav aria-label="Categories" className="mb-8 flex flex-wrap gap-2">
      <NavLink href={hrefFor(null)} active={value === null} onSelect={() => onSelect(null)}>
        All
      </NavLink>
      {withSlug.map((category) => (
        <NavLink
          key={category.slug}
          href={hrefFor(category.slug)}
          active={value === category.slug}
          onSelect={() => onSelect(category.slug)}
        >
          {category.name}
        </NavLink>
      ))}
    </nav>
  )
}
