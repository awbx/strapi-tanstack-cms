/** Types of the admin routes (server/controllers/admin.ts, SPEC.md §12) and small helpers. */
import type { Condition, FormDefinition, Translatable } from '@cms/forms';

import { PLUGIN_ID } from '../../shared/constants';

export const API = `/${PLUGIN_ID}`;

export type FormStatus = 'draft' | 'published' | 'closed';
export type AccessMode = 'public' | 'signed-in' | 'unlisted';
export type Availability = 'open' | 'scheduled' | 'closed' | 'full';

export interface FormListItem {
  id: number;
  documentId: string;
  name: string;
  slug: string;
  title: Translatable | null;
  formStatus: FormStatus;
  access: AccessMode;
  version: number;
  hasChanges: boolean;
  availability: Availability;
  submissionCount: number;
  maxSubmissions: number | null;
  opensAt: string | null;
  closesAt: string | null;
  lastSubmissionAt: string | null;
  updatedAt: string;
  /** The next scheduled change (feat/forms-schedule), if any. */
  nextSchedule?: NextSchedule | null;
}

/** What a schedule does when its time comes. */
export type ScheduleAction = 'publish' | 'close' | 'open';

/** The list's summary of a form's next scheduled change. */
export interface NextSchedule {
  action: ScheduleAction;
  publishAt: string;
}

/** A scheduled change of a form (POST/DELETE /forms/forms/:id/schedule…). */
export interface Schedule {
  id: number | string;
  action: ScheduleAction;
  publishAt: string;
  createdAt: string;
  createdBy: { id: number | null; name: string } | null;
  /** The draft was edited after this was scheduled (a scheduled publish keeps the version reviewed then). */
  draftChangedSince: boolean;
}

/** A schedule that gave up (kept until dismissed with DELETE …/schedule/:id). */
export interface FailedSchedule {
  id: number | string;
  action: ScheduleAction;
  publishAt: string;
  error: string;
  failedAt: string | null;
}

/** What POST / DELETE …/schedule answer (in `data`). */
export interface ScheduleLists {
  schedules: Schedule[];
  failedSchedules: FailedSchedule[];
}

/** A webhook; users who may not change webhooks only get `{ id, host, enabled }`. */
export interface Webhook {
  id?: string;
  url: string;
  secret?: string;
  enabled?: boolean;
  host?: string;
}

/** Staff: admin users who may read the form (fixed `to`, or per option of a select or radio `toField` via `toMap`). */
export interface StaffRoute {
  to?: string[];
  toField?: string;
  toMap?: Record<string, string[]>;
  when?: Condition;
}

export interface Notifications {
  staff?: StaffRoute[];
  confirmation?: { enabled?: boolean; emailField?: string; subject?: Translatable; body?: Translatable; includeAnswers?: boolean; includeFreeText?: boolean };
}

/** Settings only users with "Read submissions" (and "Manage forms") may change: where submissions go. */
export const DESTINATION_KEYS = ['notifications', 'webhooks'] as const;

export interface SuccessSetting {
  type: 'message' | 'redirect' | 'another';
  message?: Translatable;
  url?: string;
  anotherLabel?: Translatable;
}

/** GET /forms/forms/:id. */
export interface FormAdmin {
  id: number;
  documentId: string;
  name: string;
  slug: string;
  title: Translatable | null;
  description: Translatable | null;
  formStatus: FormStatus;
  access: AccessMode;
  accessToken?: string;
  opensAt: string | null;
  closesAt: string | null;
  maxSubmissions: number | null;
  submissionCount: number;
  closedMessage: Translatable | null;
  success: SuccessSetting | null;
  notifications: Notifications | null;
  webhooks: Webhook[] | null;
  duplicates: 'none' | 'user' | 'email';
  duplicateField: string | null;
  allowedRoles: number[] | null;
  retentionDays: number | null;
  definition: FormDefinition;
  version: number;
  hasChanges: boolean;
  availability: Availability;
  lastPublishedAt: string | null;
  updatedAt: string;
  /** Pending scheduled changes, soonest first (feat/forms-schedule). */
  schedules?: Schedule[];
  /** Schedules that could not run (e.g. the draft became invalid). */
  failedSchedules?: FailedSchedule[];
}

/** The settings PUT /forms/forms/:id takes (everything but the definition). */
export const SETTING_KEYS = [
  'name',
  'slug',
  'title',
  'description',
  'access',
  'opensAt',
  'closesAt',
  'maxSubmissions',
  'closedMessage',
  'success',
  'notifications',
  'webhooks',
  'duplicates',
  'duplicateField',
  'allowedRoles',
  'retentionDays',
] as const;
export type Settings = Pick<FormAdmin, (typeof SETTING_KEYS)[number]>;

export interface SiteConfig {
  siteUrl: string | null;
  auth: boolean;
  turnstile: boolean;
  /** Confirmation emails may be turned on (Turnstile set up, or the requirement lifted). */
  confirmations?: boolean;
  /** This user may change notifications and webhooks (needs "Read submissions" too). */
  integrations?: boolean;
}

export interface ValidationIssue {
  pointer: string;
  message: string;
}

export interface DefinitionReport {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface TableFieldMeta {
  path: string;
  label: string;
  type: string;
  removed: boolean;
  options?: Array<{ value: string; label: string }>;
}

export interface SubmissionItem {
  id: string;
  submissionStatus: string;
  version: number;
  language: string | null;
  email: string | null;
  createdAt: string;
  updatedAt: string;
  assignee: { id: number; name: string } | null;
  cells: Record<string, string>;
  preview: Array<{ label: string; text: string }>;
}

export interface SubmissionList {
  data: SubmissionItem[];
  meta: { pagination: { page: number; pageSize: number; total: number; pageCount: number }; truncated: boolean; fields: TableFieldMeta[] };
}

export interface SubmissionDetail {
  id: string;
  form: { id: number; name: string; slug: string };
  version: number;
  submissionStatus: string;
  spamReason: string | null;
  language: string | null;
  sourcePage: string | null;
  email: string | null;
  user: { id: number; username: string; email: string } | null;
  assignee: { id: number; firstname?: string; lastname?: string; email?: string } | null;
  notes: Array<{ at: string; author: string; text: string }>;
  notified: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  answers: Record<string, unknown>;
  summary: Array<{ path: string; label: string; type: string; text: string }>;
  files: Array<{ ref: string; field: string; name: string; type: string; size: number }>;
}

export interface Stats {
  from: string;
  to: string;
  submissions: Array<{ day: string; count: number }>;
  starts: Array<{ day: string; count: number }>;
  totals: { submissions: number; spam: number; starts: number; completionRate: number | null; allTime: number; byStatus: Record<string, number> };
}

export interface Delivery {
  id: number;
  url: string;
  event: string;
  deliveryStatus: 'pending' | 'delivered' | 'failed';
  attempts: number;
  lastStatus: number | null;
  lastError: string | null;
  nextAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

export interface Assignee {
  id: number;
  name: string;
  email: string;
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const formatDate = (value: string | null | undefined) => (value ? dateTime.format(new Date(value)) : '—');

/** Strapi's error body: message and field errors (`path` arrays) as lines. */
export function errorLines(error: unknown): string[] {
  const body = (error as { response?: { data?: { error?: { message?: string; details?: { errors?: Array<{ path: string[]; message: string }> } } } } })?.response?.data?.error;
  if (!body) return [(error as Error)?.message ?? 'Request failed'];
  const fields = body.details?.errors ?? [];
  return [body.message ?? 'Request failed', ...fields.map((item) => `${item.path.length ? `/${item.path.join('/')}: ` : ''}${item.message}`)];
}

/** The status and machine-readable code of a failed request. */
export function errorCode(error: unknown): { status?: number; code?: string; details?: Record<string, unknown> } {
  const response = (error as { response?: { status?: number; data?: { error?: { details?: Record<string, unknown> } } } })?.response;
  const details = response?.data?.error?.details;
  return { status: response?.status, code: typeof details?.code === 'string' ? details.code : undefined, details };
}

/** Saves a response blob as a file. */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A random secret (webhook rotation), URL-safe. */
export function randomSecret(length = 40): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
}
