/**
 * The `/search` page's body: the query box, type tabs with counts, the hits
 * with their highlighted passages, pagination, and the states (nothing typed
 * yet, no results, search unavailable). Router-free: the route passes the
 * links (`hrefFor`) and the client-side navigation (`onNavigate`).
 */
import type { SearchContentType } from '@cms/shared/search'
import { SEARCH_CONTENT_TYPES } from '@cms/shared/search'
import { Link } from '@tanstack/react-router'
import { CircleAlert, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import type * as React from 'react'

import { CategoryBadge } from '@/components/content/category-badge'
import { Image } from '@/components/generic/image'
import { ListEmpty } from '@/components/content/list-layout'
import { ListPagination } from '@/components/lists/list-controls'
import { Button } from '@/components/ui/button'
import { SEARCH_QUERY_MAX_LENGTH, type SearchHit, type SearchResult } from '@/lib/site-search/schema'
import { cn } from '@/lib/utils'

import { Highlight } from './highlight'
import { useT } from '@/lib/i18n/use-t'

export interface SearchState {
  q: string
  type: SearchContentType | null
  page: number
}

export interface SearchPageViewProps extends SearchState {
  /** Null while there is no query. */
  result: SearchResult | null
  /** The page's search path in its language (`/search`, `/fr/search`), the form's action. */
  action: string
  hrefFor: (state: Partial<SearchState>) => string
  onNavigate: (state: Partial<SearchState>, options?: { scroll?: boolean }) => void
  /** The current language's name, for the empty state. */
  languageName?: string
  stale?: boolean
}

function SearchForm({ q, action, onSubmit }: { q: string; action: string; onSubmit: (q: string) => void }) {
  const [value, setValue] = useState(q)
  const t = useT()
  // Back and forward change the query in the URL: follow it.
  useEffect(() => setValue(q), [q])
  return (
    <form
      role="search"
      action={action}
      method="get"
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit(value.trim())
      }}
      className="relative max-w-2xl"
    >
      <label htmlFor="site-search-q" className="sr-only">
        {t('search.label')}
      </label>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-5 size-5 -translate-y-1/2 text-muted-foreground" />
      <input
        id="site-search-q"
        name="q"
        type="search"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        maxLength={SEARCH_QUERY_MAX_LENGTH}
        placeholder={t('search.placeholder')}
        autoComplete="off"
        enterKeyHint="search"
        className={cn(
          'h-14 w-full rounded-full border border-input bg-card pr-32 pl-13 text-base shadow-xs shadow-foreground/[0.03] outline-none sm:text-lg',
          'placeholder:text-muted-foreground/80 hover:border-foreground/25 focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/20',
          '[&::-webkit-search-cancel-button]:hidden',
        )}
      />
      <Button type="submit" className="absolute top-1/2 right-2 h-10 -translate-y-1/2 rounded-full px-5">
        {t('search.button')}
      </Button>
    </form>
  )
}

function TypeTabs({
  result,
  type,
  hrefFor,
  onNavigate,
}: Pick<SearchPageViewProps, 'type' | 'hrefFor' | 'onNavigate'> & { result: Extract<SearchResult, { ok: true }> }) {
  const t = useT()
  const all = SEARCH_CONTENT_TYPES.reduce((sum, type) => sum + result.facets[type], 0)
  const tabs: Array<{ value: SearchContentType | null; label: string; count: number }> = [
    { value: null, label: t('common.all'), count: all },
    ...SEARCH_CONTENT_TYPES.map((type) => ({ value: type, label: t(`search.typePlural.${type}`), count: result.facets[type] })),
  ]
  return (
    <nav aria-label={t('search.types')} className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex gap-2 py-1">
        {tabs.map((tab) => {
          const active = tab.value === type
          return (
            <li key={tab.label}>
              <a
                href={hrefFor({ type: tab.value, page: 1 })}
                aria-current={active ? 'page' : undefined}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
                  event.preventDefault()
                  onNavigate({ type: tab.value, page: 1 })
                }}
                className={cn(
                  'inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors outline-none',
                  'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                  active
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground',
                )}
              >
                {tab.label}
                <span className={cn('tabular-nums', active ? 'text-background/70' : 'text-muted-foreground/70')}>{tab.count}</span>
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

export function SearchHitRow({ hit }: { hit: SearchHit }) {
  const t = useT()
  return (
    <article className="group relative flex gap-6 rounded-2xl py-7 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring has-[a:focus-visible]:ring-offset-4 has-[a:focus-visible]:ring-offset-background">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          <span>{t(`search.type.${hit.type}`)}</span>
          {hit.categoryName && <CategoryBadge className="normal-case tracking-normal">{hit.categoryName}</CategoryBadge>}
          {hit.publishedAt && hit.type !== 'page' && (
            <time dateTime={hit.publishedAt} className="font-medium tracking-normal normal-case">
              {t.date(hit.publishedAt)}
            </time>
          )}
        </p>
        <h2 className="mt-2 text-xl leading-snug font-semibold sm:text-2xl">
          <Link
            to={hit.url}
            className="decoration-primary decoration-2 underline-offset-4 outline-none group-hover:underline after:absolute after:inset-0"
          >
            <Highlight segments={hit.titleSegments} />
          </Link>
        </h2>
        {hit.snippet.length > 0 && (
          <p className="mt-2 line-clamp-3 text-pretty text-muted-foreground">
            <Highlight segments={hit.snippet} className="text-foreground" />
          </p>
        )}
        <p className="mt-3 truncate font-mono text-xs text-muted-foreground">{hit.url}</p>
      </div>
      {hit.image && (
        <Image
          media={hit.image}
          alt=""
          sizes="9rem"
          maxWidth={320}
          objectFit="cover"
          className="hidden aspect-[4/3] w-36 shrink-0 self-center rounded-xl bg-muted sm:block"
        />
      )}
    </article>
  )
}

function Unavailable() {
  const t = useT()
  return (
    <div role="alert" className="flex items-start gap-4 rounded-2xl border border-destructive/30 bg-destructive/5 px-6 py-6">
      <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-destructive" />
      <div>
        <h2 className="font-semibold">{t('search.unavailableTitle')}</h2>
        {/* The server's message is English: the page's own words. */}
        <p className="mt-1 text-pretty text-muted-foreground">{t('search.unavailable')}</p>
      </div>
    </div>
  )
}

function Section({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('mt-10 sm:mt-12', className)}>{children}</div>
}

export function SearchPageView({ q, type, page, result, action, hrefFor, onNavigate, languageName, stale }: SearchPageViewProps) {
  const t = useT()
  const header = (
    <header className="max-w-3xl">
      <h1 className="text-5xl leading-[1.05] font-semibold sm:text-6xl">{t('search.title')}</h1>
      <p className="mt-5 max-w-xl text-pretty text-lg text-muted-foreground sm:text-xl">
        {languageName ? t('search.introIn', { language: languageName }) : t('search.intro')}
      </p>
    </header>
  )
  const form = (
    <Section>
      <SearchForm q={q} action={action} onSubmit={(value) => onNavigate({ q: value, type: null, page: 1 })} />
    </Section>
  )

  if (!q || !result) {
    return (
      <>
        {header}
        {form}
        <Section>
          <ListEmpty title={t('search.emptyTitle')} description={t('search.emptyText')} />
        </Section>
      </>
    )
  }

  if (!result.ok) {
    return (
      <>
        {header}
        {form}
        <Section>
          <Unavailable />
        </Section>
      </>
    )
  }

  const total = SEARCH_CONTENT_TYPES.reduce((sum, key) => sum + result.facets[key], 0)
  const scope = type ? t(`search.scope.${type}`) : null
  const query = result.query
  return (
    <>
      {header}
      {form}
      <Section className="border-b pb-6">
        <TypeTabs result={result} type={type} hrefFor={hrefFor} onNavigate={onNavigate} />
      </Section>
      <div aria-busy={stale} className={cn('motion-safe:transition-opacity', stale && 'opacity-60')}>
        <p role="status" className="mt-6 text-sm text-muted-foreground">
          {result.totalHits === 0
            ? scope
              ? t('search.noResultsForIn', { query, scope })
              : t('search.noResultsFor', { query })
            : scope
              ? t('search.resultsForIn', { count: result.totalHits, query, scope })
              : t('search.resultsFor', { count: result.totalHits, query })}
        </p>
        {result.hits.length === 0 ? (
          <Section className="mt-6">
            <ListEmpty
              title={t('search.noResultsTitle', { query })}
              description={scope && total > 0 ? t('search.elsewhere', { scope, count: total }) : t('search.tryOther')}
            >
              {type && total > 0 && (
                <Button asChild size="lg">
                  <a
                    href={hrefFor({ type: null, page: 1 })}
                    onClick={(event) => {
                      event.preventDefault()
                      onNavigate({ type: null, page: 1 })
                    }}
                  >
                    {t('search.showAll')}
                  </a>
                </Button>
              )}
            </ListEmpty>
          </Section>
        ) : (
          <ol className="divide-y">
            {result.hits.map((hit) => (
              <li key={hit.id}>
                <SearchHitRow hit={hit} />
              </li>
            ))}
          </ol>
        )}
        <ListPagination
          page={page}
          pageCount={result.totalPages}
          hrefFor={(p) => hrefFor({ page: p })}
          onSelect={(p) => onNavigate({ page: p }, { scroll: true })}
        />
      </div>
    </>
  )
}
