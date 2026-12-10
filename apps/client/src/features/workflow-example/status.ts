import { canEdit, type RequestKind, type RequestStatus, type WorkflowRequest } from '@cms/strapi-schemas/workflow-example'

export const STATUS_LABELS: Record<RequestStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  in_review: 'In review',
  changes_requested: 'Changes requested',
  approved: 'Approved',
  rejected: 'Rejected',
}

/** What the status means for the person who filed the request. */
export const STATUS_DESCRIPTIONS: Record<RequestStatus, string> = {
  draft: 'Not sent yet. Finish the steps and submit it.',
  submitted: 'Sent. Staff will pick it up shortly.',
  in_review: 'Staff are reviewing it now.',
  changes_requested: 'Staff asked for changes. Edit it and send it again.',
  approved: 'Approved. You are all set.',
  rejected: 'Not approved this time.',
}

/** Badge colours on the Acme palette: neutral while waiting, primary in progress, green/red when decided. */
export const STATUS_TONES: Record<RequestStatus, string> = {
  draft: 'border-dashed border-foreground/25 bg-transparent text-muted-foreground',
  submitted: 'border-transparent bg-secondary text-secondary-foreground',
  in_review: 'border-transparent bg-accent text-accent-foreground',
  changes_requested: 'border-transparent bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100',
  approved: 'border-transparent bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100',
  rejected: 'border-transparent bg-destructive/10 text-destructive',
}

export const KIND_LABELS: Record<RequestKind, string> = {
  room: 'Book a meeting room',
  equipment: 'Order equipment',
  event: 'Propose an event',
}

/** The user may change the fields only while the request is a draft or sent back. */
export function isEditable(request: Pick<WorkflowRequest, 'status' | 'access'>) {
  return request.access === 'owner' && canEdit(request.status)
}

/** No more changes will come: the live connection can close. */
export function isFinal(status: RequestStatus) {
  return status === 'approved' || status === 'rejected'
}

export function formatDate(value?: string | null, withTime = false) {
  if (!value) return ''
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value)
  return new Intl.DateTimeFormat('en', withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(date)
}
