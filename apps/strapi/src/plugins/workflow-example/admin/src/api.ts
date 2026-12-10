/**
 * The admin routes' shapes (server/controllers/admin.ts). The request itself
 * is the shared `WorkflowRequest` (@cms/strapi-schemas/workflow-example).
 */
import type { RequestKind, RequestStatus, Transition, WorkflowRequest } from '@cms/strapi-schemas/workflow-example';

export const STATUSES: RequestStatus[] = ['draft', 'submitted', 'in_review', 'changes_requested', 'approved', 'rejected'];

export interface RequestRow {
  documentId: string;
  kind: RequestKind;
  title: string;
  status: RequestStatus;
  neededOn: string | null;
  location: string | null;
  submitter: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RequestList {
  data: RequestRow[];
  meta: { pagination: { page: number; pageSize: number; total: number; pageCount: number } };
}

export interface StaffRequest extends WorkflowRequest {
  submitter: { username: string; email: string } | null;
  transitions: Transition[];
}

export interface Stats {
  counts: Record<RequestStatus, number>;
  newest: Array<{ documentId: string; kind: RequestKind; title: string; submitter: string | null; updatedAt: string }>;
}

export const STATUS_LABELS: Record<RequestStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  in_review: 'In review',
  changes_requested: 'Changes requested',
  approved: 'Approved',
  rejected: 'Rejected',
};

export const STATUS_VARIANTS: Record<RequestStatus, 'neutral' | 'secondary' | 'alternative' | 'warning' | 'success' | 'danger'> = {
  draft: 'neutral',
  submitted: 'secondary',
  in_review: 'alternative',
  changes_requested: 'warning',
  approved: 'success',
  rejected: 'danger',
};

export const KIND_LABELS: Record<RequestKind, string> = { room: 'Meeting room', equipment: 'Equipment', event: 'Event' };

export const ACTION_LABELS: Record<string, string> = {
  start_review: 'Start review',
  request_changes: 'Request changes',
  approve: 'Approve',
  reject: 'Reject',
};

const dateTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const dateOnly = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
export const formatDateTime = (value: string | null | undefined) => (value ? dateTime.format(new Date(value)) : '—');
export const formatDate = (value: string | null | undefined) => (value ? dateOnly.format(new Date(`${value}T00:00:00Z`)) : '—');
