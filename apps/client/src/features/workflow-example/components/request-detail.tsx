/*
 * A request's page: everything that was filed, the status with its history,
 * the staff note, the comment thread, kept live over Server-Sent Events.
 */
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema'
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
import { isEditable, KIND_LABELS, STATUS_DESCRIPTIONS, STATUS_LABELS } from '../status'
import type { WorkflowRequest } from '@cms/strapi-schemas/workflow-example'

import { $api } from '@/lib/api'
import { DateTime, StatusBadge } from './status-badge'

export function RequestDetail({ documentId }: { documentId: string }) {
  const { connection, announcement } = useRequestLive(documentId)
  // Without a live connection, a return to the tab refetches instead.
  const request = useSuspenseQuery({ ...requestQueries.detail(documentId), refetchOnWindowFocus: connection !== 'open' }).data.data
  const owner = request.access === 'owner'

  return (
    <div className="relative isolate">
      <div aria-hidden className="bg-primary/10 absolute -top-24 right-0 -z-10 size-[26rem] rounded-full blur-3xl" />
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <Link
          to="/requests"
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -ml-1 inline-flex items-center gap-1.5 rounded-md px-1 text-sm focus-visible:ring-2 focus-visible:outline-none"
        >
          <ArrowLeft aria-hidden className="size-4" />
          All requests
        </Link>

        <header className="mt-6 space-y-4 border-b pb-8">
          <p className="text-primary flex items-center gap-2 text-xs font-semibold tracking-[0.18em] uppercase">
            <span aria-hidden className="bg-primary h-px w-6" />
            {KIND_LABELS[request.kind]}
          </p>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <h1 className="text-3xl font-semibold text-balance sm:text-5xl">{request.title}</h1>
            <div className="flex shrink-0 items-center gap-2 sm:pt-2">
              {request.access === 'watcher' && (
                <Badge variant="outline" className="text-muted-foreground">
                  <Eye aria-hidden />
                  Watching
                </Badge>
              )}
              <StatusBadge status={request.status} className="px-3 py-1 text-sm" data-testid="request-status" />
            </div>
          </div>
          <p className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span>{STATUS_DESCRIPTIONS[request.status]}</span>
            <LiveIndicator connection={connection} />
          </p>
          <p aria-live="polite" aria-atomic="true" className="sr-only" data-testid="status-announcement">
            {announcement}
          </p>
        </header>

        <StaffNote request={request} owner={owner} />

        <div className="grid gap-8 pt-8 lg:grid-cols-[1fr_20rem] lg:gap-12">
          <div className="min-w-0 space-y-6">
            <Card title="Details">
              <dl className="divide-y text-sm">
                <Row label="Needed on" value={request.neededOn ? <DateTime value={request.neededOn} withTime={false} /> : null} />
                {request.location && (
                  <Row
                    label="Location"
                    value={
                      <>
                        {request.location.name}
                        {request.location.site && <span className="text-muted-foreground font-normal">, {request.location.site.name}</span>}
                        {request.location.capacity ? (
                          <span className="text-muted-foreground block text-xs font-normal">Up to {request.location.capacity} people</span>
                        ) : null}
                      </>
                    }
                  />
                )}
                <Row label="Description" value={request.description} multiline />
              </dl>
              {request.items.length > 0 && (
                <div className="mt-2">
                  <h3 className="mb-2 text-sm font-semibold">Equipment</h3>
                  <ul className="divide-y rounded-xl border text-sm">
                    {request.items.map((item, index) => (
                      <li key={`${item.equipment?.documentId ?? 'removed'}-${index}`} className="flex items-start gap-3 px-4 py-3">
                        <span className="bg-muted flex h-7 min-w-9 items-center justify-center rounded-md px-2 font-semibold tabular-nums">
                          {item.quantity}×
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{item.equipment?.name ?? 'Equipment removed'}</span>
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
            <Card title="Timeline">
              <Timeline request={request} />
            </Card>
            <Card title="People">
              <dl className="divide-y text-sm">
                <Row label="Contact" value={[request.contactName, request.contactEmail, request.contactPhone].filter(Boolean).join('\n')} multiline stacked />
                <Row label="Reviewer" value={request.reviewer?.name} stacked />
                <Row label="Watchers" value={request.watchers.map((watcher) => (watcher.email ? `${watcher.name} (${watcher.email})` : watcher.name)).join('\n')} multiline stacked />
              </dl>
            </Card>
            {request.tags.length > 0 && (
              <Card title="Tags">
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
  return (
    <span className="inline-flex items-center gap-1.5 text-xs" title={live ? 'Status updates appear here as they happen' : 'Reconnecting'}>
      <span aria-hidden className={cn('relative flex size-2', !live && 'opacity-50')}>
        {live && <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-60 motion-reduce:hidden" />}
        <span className={cn('relative inline-flex size-2 rounded-full', live ? 'bg-emerald-500' : 'bg-muted-foreground')} />
      </span>
      {live ? 'Live' : connection === 'retrying' ? 'Reconnecting…' : 'Connecting…'}
    </span>
  )
}

function StaffNote({ request, owner }: { request: WorkflowRequest; owner: boolean }) {
  if (request.status === 'draft' && owner) {
    return (
      <Callout tone="muted" title="This request is still a draft">
        <p>Finish the steps and submit it when you are ready.</p>
        <Button asChild className="mt-4">
          <Link to="/requests/new" search={{ id: request.documentId }}>
            <Pencil aria-hidden />
            Continue the draft
          </Link>
        </Button>
      </Callout>
    )
  }
  if (!request.lastNote || (request.status !== 'changes_requested' && request.status !== 'rejected' && request.status !== 'approved')) return null
  const changes = request.status === 'changes_requested'
  return (
    <Callout tone={changes ? 'warning' : request.status === 'rejected' ? 'destructive' : 'muted'} title={changes ? 'Staff asked for changes' : 'Note from staff'}>
      <blockquote className="text-base whitespace-pre-line" data-testid="staff-note">
        {request.lastNote}
      </blockquote>
      {changes && owner && isEditable(request) && (
        <Button asChild className="mt-4">
          <Link to="/requests/$documentId/edit" params={{ documentId: request.documentId }}>
            <Pencil aria-hidden />
            Edit and resubmit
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

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  const id = `card-${title.toLowerCase().replace(/\s+/g, '-')}`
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
  return (
    <div className={cn('grid gap-1 py-2.5', !stacked && 'sm:grid-cols-[8rem_1fr] sm:gap-4')}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn('font-medium break-words', multiline && 'whitespace-pre-line')}>
        {value || <span className="text-muted-foreground font-normal">None</span>}
      </dd>
    </div>
  )
}

function Timeline({ request }: { request: WorkflowRequest }) {
  const entries = request.history
  if (entries.length === 0) {
    return <p className="text-muted-foreground text-sm">Created <DateTime value={request.createdAt} />.</p>
  }
  return (
    <ol className="relative space-y-5 text-sm" aria-label="Status history">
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
                {STATUS_LABELS[entry.to] ?? entry.to}
                <span className="text-muted-foreground font-normal"> · {entry.by === 'staff' ? 'staff' : 'you'}</span>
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
  const form = useTypedForm<z.infer<typeof commentSchema>>({ defaultValues: { body: '' }, resolver: standardSchemaResolver(commentSchema) })
  const post = $api.useMutation('post', '/workflow-example/requests/{documentId}/comments')
  const { queryKey } = requestQueries.detail(request.documentId)

  return (
    <Card title="Comments">
      {comments.length === 0 ? (
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          <MessageSquare aria-hidden className="size-4" />
          No comments yet. Ask staff a question here.
        </p>
      ) : (
        <ol className="space-y-4" aria-label="Comment thread">
          {comments.map((comment) => {
            const staff = comment.authorType === 'staff'
            const name = comment.mine ? 'You' : comment.authorName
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
                    {staff && <span className="text-muted-foreground"> · staff</span>}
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
        formProps={{ 'aria-label': 'Post a comment', className: 'space-y-3 border-t pt-4' }}
        onSubmit={async ({ body }) => {
          try {
            const created = await post.mutateAsync({ params: { path: { documentId: request.documentId } }, body: { data: { body } } })
            queryClient.setQueryData<RequestResponse>(queryKey, (old) => {
              if (!old || old.data.comments.some((comment) => comment.documentId === created.data.documentId)) return old
              return { ...old, data: { ...old.data, comments: [...old.data.comments, created.data] } }
            })
            form.reset({ body: '' })
          } catch (error) {
            setStrapiErrors(form, error, 'Your comment could not be posted. Try again.')
          }
        }}
      >
        <TextareaField control={form.control} name="body" label="Your comment" rows={3} maxLength={2000} />
        <div className="flex justify-end">
          <SubmitButton label="Post comment" loadingText="Posting…" className="min-w-36" />
        </div>
      </SuperForm>
    </Card>
  )
}
