/*
 * A request's page: everything that was filed, the status with its history,
 * the staff note, the comment thread, kept live over Server-Sent Events.
 */
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, Eye, MessageSquare, MessageSquareWarning, Pencil } from 'lucide-react'
import { z } from 'zod'

import { setStrapiErrors } from '@/components/forms/strapi-errors'
import { SubmitButton } from '@/components/forms/fields/submit'
import { TextareaField } from '@/components/forms/fields/textarea'
import { SuperForm } from '@/components/forms/super-form'
import { useTypedForm } from '@/components/forms/use-typed-form'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { useRequestLive } from '../hooks/use-request-live'
import { requestQueries, type RequestResponse } from '../queries'
import { isEditable, kindLabel, statusLabel, statusText } from '../status'
import type { WorkflowRequest } from '@cms/strapi-schemas/workflow-example'

import { $api } from '@/lib/api'
import { DateTime, StatusBadge } from './status-badge'
import { useSchemaResolver } from '@/components/forms/resolver'
import { useT } from '@/lib/i18n/use-t'
import { Trans } from '@/lib/i18n/use-t'

export function RequestDetail({ documentId }: { documentId: string }) {
  const { connection, announcement } = useRequestLive(documentId)
  // Without a live connection, a return to the tab refetches instead.
  const request = useSuspenseQuery({ ...requestQueries.detail(documentId), refetchOnWindowFocus: connection !== 'open' }).data.data
  const owner = request.access === 'owner'
  const t = useT()

  return (
    <div className="relative isolate">
      <div aria-hidden className="bg-primary/10 absolute -top-24 right-0 -z-10 size-[26rem] rounded-full blur-3xl" />
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <Link
          to="/requests"
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -ml-1 inline-flex items-center gap-1.5 rounded-md px-1 text-sm focus-visible:ring-2 focus-visible:outline-none"
        >
          <ArrowLeft aria-hidden className="size-4" />
          {t('requests.all')}
        </Link>

        <header className="mt-6 space-y-4 border-b pb-8">
          <p className="text-primary flex items-center gap-2 text-xs font-semibold tracking-[0.18em] uppercase">
            <span aria-hidden className="bg-primary h-px w-6" />
            {kindLabel(t, request.kind)}
          </p>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <h1 className="text-3xl font-semibold text-balance sm:text-5xl">{request.title}</h1>
            <div className="flex shrink-0 items-center gap-2 sm:pt-2">
              {request.access === 'watcher' && (
                <Badge variant="outline" className="text-muted-foreground">
                  <Eye aria-hidden />
                  {t('requests.watching')}
                </Badge>
              )}
              <StatusBadge status={request.status} className="px-3 py-1 text-sm" data-testid="request-status" />
            </div>
          </div>
          <p className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span>{statusText(t, request.status)}</span>
            <LiveIndicator connection={connection} />
          </p>
          <p aria-live="polite" aria-atomic="true" className="sr-only" data-testid="status-announcement">
            {announcement}
          </p>
        </header>

        <StaffNote request={request} owner={owner} />

        <div className="grid gap-8 pt-8 lg:grid-cols-[1fr_20rem] lg:gap-12">
          <div className="min-w-0 space-y-6">
            <Card id="details" title={t('requests.detail.details')}>
              <dl className="divide-y text-sm">
                <Row label={t('requests.form.neededOn')} value={request.neededOn ? <DateTime value={request.neededOn} withTime={false} /> : null} />
                {request.location && (
                  <Row
                    label={t('requests.form.location')}
                    value={
                      <>
                        {request.location.name}
                        {request.location.site && <span className="text-muted-foreground font-normal">, {request.location.site.name}</span>}
                        {request.location.capacity ? (
                          <span className="text-muted-foreground block text-xs font-normal">
                            {t('requests.detail.upToPeople', { count: request.location.capacity })}
                          </span>
                        ) : null}
                      </>
                    }
                  />
                )}
                <Row label={t('requests.form.description')} value={request.description} multiline />
              </dl>
              {request.items.length > 0 && (
                <div className="mt-2">
                  <h3 className="mb-2 text-sm font-semibold">{t('requests.form.equipment')}</h3>
                  <ul className="divide-y rounded-xl border text-sm">
                    {request.items.map((item, index) => (
                      <li key={`${item.equipment?.documentId ?? 'removed'}-${index}`} className="flex items-start gap-3 px-4 py-3">
                        <span className="bg-muted flex h-7 min-w-9 items-center justify-center rounded-md px-2 font-semibold tabular-nums">
                          {item.quantity}×
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{item.equipment?.name ?? t('requests.detail.removed')}</span>
                          {item.equipment?.sku && <span className="text-muted-foreground block text-xs">{item.equipment.sku}</span>}
                          {item.note && <span className="text-muted-foreground block">{item.note}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>

            <Comments request={request} />
          </div>

          <aside className="space-y-6">
            <Card id="timeline" title={t('requests.detail.timeline')}>
              <Timeline request={request} />
            </Card>
            <Card id="people" title={t('requests.detail.people')}>
              <dl className="divide-y text-sm">
                <Row label={t('requests.steps.contact')} value={[request.contactName, request.contactEmail, request.contactPhone].filter(Boolean).join('\n')} multiline stacked />
                <Row label={t('requests.detail.reviewer')} value={request.reviewer?.name} stacked />
                <Row label={t('requests.form.watchers')} value={request.watchers.map((watcher) => (watcher.email ? `${watcher.name} (${watcher.email})` : watcher.name)).join('\n')} multiline stacked />
              </dl>
            </Card>
            {request.tags.length > 0 && (
              <Card id="tags" title={t('requests.form.tags')}>
                <ul className="flex flex-wrap gap-1.5">
                  {request.tags.map((tag) => (
                    <li key={tag.documentId}>
                      <Badge variant="outline">{tag.name}</Badge>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </aside>
        </div>
      </div>
    </div>
  )
}

function LiveIndicator({ connection }: { connection: string }) {
  const live = connection === 'open'
  const t = useT()
  return (
    <span className="inline-flex items-center gap-1.5 text-xs" title={live ? t('requests.detail.liveTitle') : t('requests.detail.reconnectingTitle')}>
      <span aria-hidden className={cn('relative flex size-2', !live && 'opacity-50')}>
        {live && <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-60 motion-reduce:hidden" />}
        <span className={cn('relative inline-flex size-2 rounded-full', live ? 'bg-emerald-500' : 'bg-muted-foreground')} />
      </span>
      {live ? t('requests.detail.live') : connection === 'retrying' ? t('requests.detail.reconnecting') : t('requests.detail.connecting')}
    </span>
  )
}

function StaffNote({ request, owner }: { request: WorkflowRequest; owner: boolean }) {
  const t = useT()
  if (request.status === 'draft' && owner) {
    return (
      <Callout tone="muted" title={t('requests.detail.draftTitle')}>
        <p>{t('requests.detail.draftText')}</p>
        <Button asChild className="mt-4">
          <Link to="/requests/new" search={{ id: request.documentId }}>
            <Pencil aria-hidden />
            {t('requests.detail.continueDraft')}
          </Link>
        </Button>
      </Callout>
    )
  }
  if (!request.lastNote || (request.status !== 'changes_requested' && request.status !== 'rejected' && request.status !== 'approved')) return null
  const changes = request.status === 'changes_requested'
  return (
    <Callout tone={changes ? 'warning' : request.status === 'rejected' ? 'destructive' : 'muted'} title={changes ? t('requests.form.staffChanges') : t('requests.form.staffNote')}>
      <blockquote className="text-base whitespace-pre-line" data-testid="staff-note">
        {request.lastNote}
      </blockquote>
      {changes && owner && isEditable(request) && (
        <Button asChild className="mt-4">
          <Link to="/requests/$documentId/edit" params={{ documentId: request.documentId }}>
            <Pencil aria-hidden />
            {t('requests.detail.editResubmit')}
          </Link>
        </Button>
      )}
    </Callout>
  )
}

function Callout({ tone, title, children }: { tone: 'warning' | 'destructive' | 'muted'; title: string; children: React.ReactNode }) {
  return (
    <section
      aria-label={title}
      className={cn(
        'mt-8 flex gap-4 rounded-2xl border p-5 sm:p-6',
        tone === 'warning' && 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-50',
        tone === 'destructive' && 'border-destructive/30 bg-destructive/5',
        tone === 'muted' && 'bg-muted/60',
      )}
    >
      <MessageSquareWarning aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 flex-1">
        <h2 className="mb-2 font-sans text-base font-semibold">{title}</h2>
        {children}
      </div>
    </section>
  )
}

function Card({ id: name, title, children }: { id: string; title: string; children: React.ReactNode }) {
  const id = `card-${name}`
  return (
    <section aria-labelledby={id} className="bg-card text-card-foreground rounded-2xl border shadow-xs">
      <h2 id={id} className="px-5 pt-5 text-xl font-semibold sm:px-6">
        {title}
      </h2>
      <div className="space-y-4 px-5 pt-3 pb-5 sm:px-6 sm:pb-6">{children}</div>
    </section>
  )
}

function Row({ label, value, multiline, stacked }: { label: string; value: React.ReactNode; multiline?: boolean; stacked?: boolean }) {
  const t = useT()
  return (
    <div className={cn('grid gap-1 py-2.5', !stacked && 'sm:grid-cols-[8rem_1fr] sm:gap-4')}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn('font-medium break-words', multiline && 'whitespace-pre-line')}>
        {value || <span className="text-muted-foreground font-normal">{t('requests.detail.none')}</span>}
      </dd>
    </div>
  )
}

function Timeline({ request }: { request: WorkflowRequest }) {
  const entries = request.history
  const t = useT()
  if (entries.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        <Trans k="requests.detail.created" values={{ date: <DateTime value={request.createdAt} /> }} />
      </p>
    )
  }
  return (
    <ol className="relative space-y-5 text-sm" aria-label={t('requests.detail.history')}>
      {entries.map((entry, index) => {
        const last = index === entries.length - 1
        return (
          <li key={`${entry.at}-${index}`} className="relative flex gap-3">
            {!last && <span aria-hidden className="bg-border absolute top-5 left-[0.4375rem] h-[calc(100%+0.25rem)] w-px" />}
            <span
              aria-hidden
              className={cn('relative mt-1 size-3.5 shrink-0 rounded-full border-2', last ? 'border-primary bg-primary' : 'border-border bg-card')}
            />
            <div className="min-w-0">
              <p className="font-medium">
                {statusLabel(t, entry.to)}
                <span className="text-muted-foreground font-normal"> · {entry.by === 'staff' ? t('requests.detail.byStaff') : t('requests.detail.byYou')}</span>
              </p>
              <p className="text-muted-foreground text-xs">
                <DateTime value={entry.at} />
              </p>
              {entry.note && <p className="bg-muted mt-1.5 rounded-lg px-3 py-2 whitespace-pre-line">{entry.note}</p>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

const commentSchema = z.object({ body: z.string().trim().min(1, 'Write a comment first').max(2000, 'At most 2000 characters') })

function Comments({ request }: { request: WorkflowRequest }) {
  const queryClient = useQueryClient()
  const comments = request.comments
  const form = useTypedForm<z.infer<typeof commentSchema>>({ defaultValues: { body: '' }, resolver: useSchemaResolver(commentSchema) })
  const post = $api.useMutation('post', '/workflow-example/requests/{documentId}/comments')
  const { queryKey } = requestQueries.detail(request.documentId)
  const t = useT()

  return (
    <Card id="comments" title={t('requests.detail.comments')}>
      {comments.length === 0 ? (
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          <MessageSquare aria-hidden className="size-4" />
          {t('requests.detail.noComments')}
        </p>
      ) : (
        <ol className="space-y-4" aria-label={t('requests.detail.thread')}>
          {comments.map((comment) => {
            const staff = comment.authorType === 'staff'
            const name = comment.mine ? t('requests.detail.you') : comment.authorName
            return (
              <li key={comment.documentId} className={cn('flex gap-3', staff && 'flex-row-reverse text-right')}>
                <span
                  aria-hidden
                  className={cn(
                    'font-display flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-medium uppercase',
                    staff ? 'bg-secondary text-secondary-foreground' : 'bg-primary/10 text-primary',
                  )}
                >
                  {name.charAt(0)}
                </span>
                <div className={cn('min-w-0 max-w-[85%] rounded-2xl px-4 py-2.5', staff ? 'bg-secondary/5 border' : 'bg-muted')}>
                  <p className="text-xs">
                    <span className="font-semibold">{name}</span>
                    {staff && <span className="text-muted-foreground"> · {t('requests.detail.byStaff')}</span>}
                    <span className="text-muted-foreground"> · <DateTime value={comment.createdAt} /></span>
                  </p>
                  <p className="mt-1 text-sm break-words whitespace-pre-line text-left">{comment.body}</p>
                </div>
              </li>
            )
          })}
        </ol>
      )}

      <SuperForm
        form={form}
        formProps={{ 'aria-label': t('requests.detail.postForm'), className: 'space-y-3 border-t pt-4' }}
        onSubmit={async ({ body }) => {
          try {
            const created = await post.mutateAsync({ params: { path: { documentId: request.documentId } }, body: { data: { body } } })
            queryClient.setQueryData<RequestResponse>(queryKey, (old) => {
              if (!old || old.data.comments.some((comment) => comment.documentId === created.data.documentId)) return old
              return { ...old, data: { ...old.data, comments: [...old.data.comments, created.data] } }
            })
            form.reset({ body: '' })
          } catch (error) {
            setStrapiErrors(form, error, t('requests.detail.postFailed'))
          }
        }}
      >
        <TextareaField control={form.control} name="body" label={t('requests.detail.yourComment')} rows={3} maxLength={2000} />
        <div className="flex justify-end">
          <SubmitButton label={t('requests.detail.post')} loadingText={t('requests.detail.posting')} className="min-w-36" />
        </div>
      </SuperForm>
    </Card>
  )
}
