import { canEdit, type RequestKind, type RequestStatus, type WorkflowRequest } from '@cms/strapi-schemas/workflow-example'

import { intlLocale, type Translator } from '@/lib/i18n/translate'

/** The status's name, in `t`'s language (the raw value for one this client does not know). */
export function statusLabel(t: Translator, status: RequestStatus) {
  return (t as unknown as (key: string) => string)(`requests.status.${status}`) || status
}

/** What the status means for the person who filed the request. */
export const statusText = (t: Translator, status: RequestStatus) => t(`requests.statusText.${status}`)

/** Badge colours on the Acme palette: neutral while waiting, primary in progress, green/red when decided. */
export const STATUS_TONES: Record<RequestStatus, string> = {
  draft: 'border-dashed border-foreground/25 bg-transparent text-muted-foreground',
  submitted: 'border-transparent bg-secondary text-secondary-foreground',
  in_review: 'border-transparent bg-accent text-accent-foreground',
  changes_requested: 'border-transparent bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100',
  approved: 'border-transparent bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100',
  rejected: 'border-transparent bg-destructive/10 text-destructive',
}

export const REQUEST_KINDS = ['room', 'equipment', 'event'] as const satisfies readonly RequestKind[]

export const kindLabel = (t: Translator, kind: RequestKind) => t(`requests.kind.${kind}`)

/** The user may change the fields only while the request is a draft or sent back. */
export function isEditable(request: Pick<WorkflowRequest, 'status' | 'access'>) {
  return request.access === 'owner' && canEdit(request.status)
}

/** No more changes will come: the live connection can close. */
export function isFinal(status: RequestStatus) {
  return status === 'approved' || status === 'rejected'
}

export function formatDate(value?: string | null, withTime = false, locale = 'en') {
  if (!value) return ''
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value)
  return new Intl.DateTimeFormat(intlLocale(locale), withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(date)
}
