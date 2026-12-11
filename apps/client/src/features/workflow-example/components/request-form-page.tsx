/*
 * The pages around the stepper: a new request (`/requests/new?id=&step=`)
 * and editing one staff sent back (`/requests/:id/edit`).
 */
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowLeft, MessageSquareWarning } from 'lucide-react'
import { parseAsString, parseAsStringLiteral } from 'nuqs'

import { requestQueries } from '../queries'
import { fromRequest, type RequestFormValues, STEP_IDS } from '../schemas'
import { initialStep, RequestStepper } from './request-stepper'
import { useT } from '@/lib/i18n/use-t'

/** The form's URL state. `at` (a history token) belongs to the stepper. */
export const requestFormSearch = {
  id: parseAsString,
  step: parseAsStringLiteral(STEP_IDS),
}

interface User {
  username: string
  email: string
}

/** The account's name and email to start with; not a phone account's placeholder address (`…@phone.invalid`). */
const contactDefaults = (user: User): Partial<RequestFormValues> => ({
  contactName: user.username,
  contactEmail: user.email.endsWith('.invalid') ? '' : user.email,
})

function PageShell({ eyebrow, title, description, back, children }: { eyebrow: string; title: string; description: string; back?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="relative isolate">
      <div aria-hidden className="bg-primary/10 absolute -top-24 right-0 -z-10 size-[26rem] rounded-full blur-3xl" />
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        {back}
        <header className="mt-4 space-y-3 border-b pb-8">
          <p className="text-primary flex items-center gap-2 text-xs font-semibold tracking-[0.18em] uppercase">
            <span aria-hidden className="bg-primary h-px w-6" />
            {eyebrow}
          </p>
          <h1 className="text-4xl font-semibold text-balance sm:text-5xl">{title}</h1>
          <p className="text-muted-foreground max-w-prose text-pretty">{description}</p>
        </header>
        <div className="pt-8">{children}</div>
      </div>
    </div>
  )
}

function BackLink() {
  const t = useT()
  return (
    <Link
      to="/requests"
      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -ml-1 inline-flex items-center gap-1.5 rounded-md px-1 text-sm focus-visible:ring-2 focus-visible:outline-none"
    >
      <ArrowLeft aria-hidden className="size-4" />
      {t('requests.all')}
    </Link>
  )
}

export function NewRequestPage({ id, step, user }: { id: string | null; step: string | null; user: User }) {
  // In the cache already (the loader), so this renders on the server too.
  const request = useQuery({ ...requestQueries.detail(id ?? ''), enabled: Boolean(id) }).data?.data ?? null
  const values = fromRequest(request, contactDefaults(user))
  const t = useT()
  return (
    <PageShell
      eyebrow={t('requests.form.newEyebrow')}
      title={request?.title ? request.title : t('requests.file')}
      description={t('requests.form.newText')}
      back={<BackLink />}
    >
      <RequestStepper
        request={request}
        values={values}
        step={initialStep(values, step, request ? 'furthest' : 'start')}
        submitLabel={t('requests.form.submit')}
        syncId
      />
    </PageShell>
  )
}

export function EditRequestPage({ documentId, step }: { documentId: string; step: string | null }) {
  const request = useSuspenseQuery(requestQueries.detail(documentId)).data.data
  const values = fromRequest(request)
  const t = useT()
  return (
    <PageShell eyebrow={t('requests.form.changesEyebrow')} title={request.title} description={t('requests.form.changesText')} back={<BackLink />}>
      {request.lastNote && (
        <aside
          aria-label={t('requests.form.staffNote')}
          className="mb-8 flex gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 sm:p-5 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-50"
        >
          <MessageSquareWarning aria-hidden className="mt-0.5 size-5 shrink-0" />
          <div>
            <p className="font-semibold">{t('requests.form.staffChanges')}</p>
            <p className="mt-1 whitespace-pre-line">{request.lastNote}</p>
          </div>
        </aside>
      )}
      <RequestStepper request={request} values={values} step={initialStep(values, step, 'review')} submitLabel={t('requests.form.resubmit')} />
    </PageShell>
  )
}
