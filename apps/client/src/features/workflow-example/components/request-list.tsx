/*
 * The signed-in user's requests (and the ones they watch), filtered by
 * status in the URL (`?status=`, nuqs).
 */
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronRight, Eye, Plus } from 'lucide-react'
import { createSerializer, parseAsStringLiteral, useQueryStates } from 'nuqs'

import { ListEmpty } from '@/components/content/list-layout'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { requestQueries } from '../queries'
import { kindLabel, statusLabel } from '../status'
import { REQUEST_STATUSES, type RequestStatus } from '@cms/strapi-schemas/workflow-example'
import { DateTime, StatusBadge } from './status-badge'
import { useT } from '@/lib/i18n/use-t'
import { Trans } from '@/lib/i18n/use-t'

/** `/requests?status=in_review` */
export const requestListSearch = {
  status: parseAsStringLiteral(REQUEST_STATUSES),
}
const serialize = createSerializer(requestListSearch)

export function RequestList() {
  const [{ status }, setSearch] = useQueryStates(requestListSearch, { history: 'push' })
  const all = useSuspenseQuery(requestQueries.list()).data.data
  const shown = status ? all.filter((request) => request.status === status) : all
  const counts = new Map<RequestStatus, number>()
  for (const request of all) counts.set(request.status, (counts.get(request.status) ?? 0) + 1)
  const t = useT()

  return (
    <div className="relative isolate">
      <div aria-hidden className="bg-primary/10 absolute -top-24 right-0 -z-10 size-[26rem] rounded-full blur-3xl" />
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <header className="flex flex-col gap-6 border-b pb-8 sm:flex-row sm:items-end sm:justify-between sm:pb-10">
          <div className="space-y-3">
            <p className="text-primary flex items-center gap-2 text-xs font-semibold tracking-[0.18em] uppercase">
              <span aria-hidden className="bg-primary h-px w-6" />
              {t('requests.list.eyebrow')}
            </p>
            <h1 className="text-4xl font-semibold sm:text-5xl">{t('requests.list.title')}</h1>
            <p className="text-muted-foreground max-w-prose text-pretty">{t('requests.list.text')}</p>
          </div>
          <Button asChild size="lg" className="self-start sm:self-auto">
            <Link to="/requests/new">
              <Plus aria-hidden />
              {t('requests.file')}
            </Link>
          </Button>
        </header>

        {all.length > 0 && (
          <nav aria-label={t('requests.list.filter')} className="-mx-4 overflow-x-auto px-4 pt-6 sm:mx-0 sm:px-0">
            <ul className="flex gap-2 pb-1">
              <FilterChip label={t('requests.list.all')} count={all.length} active={!status} href={serialize('/requests', {})} onSelect={() => void setSearch({ status: null })} />
              {REQUEST_STATUSES.filter((value) => counts.has(value) || value === status).map((value) => (
                <FilterChip
                  key={value}
                  label={statusLabel(t, value)}
                  count={counts.get(value) ?? 0}
                  active={status === value}
                  href={serialize('/requests', { status: value })}
                  onSelect={() => void setSearch({ status: value })}
                />
              ))}
            </ul>
          </nav>
        )}

        <div className="pt-6">
          {shown.length === 0 ? (
            <ListEmpty
              title={status ? t('requests.list.nothing', { status: statusLabel(t, status).toLowerCase() }) : t('requests.list.none')}
              description={status ? t('requests.list.nothingText') : t('requests.list.noneText')}
            >
              {status ? (
                <Button variant="outline" size="lg" onClick={() => void setSearch({ status: null })}>
                  {t('requests.list.showAll')}
                </Button>
              ) : (
                <Button asChild size="lg">
                  <Link to="/requests/new">
                    <Plus aria-hidden />
                    {t('requests.file')}
                  </Link>
                </Button>
              )}
            </ListEmpty>
          ) : (
            <ul className="divide-y rounded-2xl border bg-card shadow-xs" aria-label={t('requests.list.label')}>
              {shown.map((request) => (
                <li key={request.documentId}>
                  <Link
                    to="/requests/$documentId"
                    params={{ documentId: request.documentId }}
                    className="hover:bg-accent/40 focus-visible:ring-ring group flex items-center gap-4 px-4 py-4 transition-colors first:rounded-t-2xl last:rounded-b-2xl focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset sm:px-6"
                  >
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold">{request.title || t('requests.list.untitled')}</span>
                        {request.access === 'watcher' && (
                          <span className="text-muted-foreground inline-flex items-center gap-1 text-xs font-medium">
                            <Eye aria-hidden className="size-3.5" />
                            {t('requests.watching')}
                          </span>
                        )}
                      </span>
                      <span className="text-muted-foreground block text-sm">
                        <Trans
                          k="requests.list.updated"
                          values={{ kind: kindLabel(t, request.kind), date: <DateTime value={request.updatedAt} withTime={false} /> }}
                        />
                      </span>
                    </span>
                    <StatusBadge status={request.status} />
                    <ChevronRight aria-hidden className="text-muted-foreground size-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}

function FilterChip({ label, count, active, href, onSelect }: { label: string; count: number; active: boolean; href: string; onSelect: () => void }) {
  return (
    <li>
      <a
        href={href}
        aria-current={active ? 'page' : undefined}
        onClick={(event) => {
          event.preventDefault()
          onSelect()
        }}
        className={cn(
          'focus-visible:ring-ring inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none',
          active ? 'border-secondary bg-secondary text-secondary-foreground' : 'bg-card hover:border-foreground/30',
        )}
      >
        {label}
        <span className={cn('text-xs tabular-nums', active ? 'opacity-80' : 'text-muted-foreground')}>{count}</span>
      </a>
    </li>
  )
}
