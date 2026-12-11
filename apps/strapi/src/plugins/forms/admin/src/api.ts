/** Types of the admin routes (server/controllers/admin.ts) and small formatting helpers. */
export interface FormListItem {
  id: number;
  documentId: string;
  name: string;
  slug: string;
  formStatus: 'draft' | 'published' | 'closed';
  access: 'public' | 'signed-in' | 'unlisted';
  version: number;
  hasChanges: boolean;
  availability: 'open' | 'scheduled' | 'closed' | 'full';
  submissionCount: number;
  maxSubmissions: number | null;
  updatedAt: string;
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

export interface SubmissionItem {
  id: string;
  submissionStatus: string;
  version: number;
  language: string | null;
  email: string | null;
  createdAt: string;
  assignee: { id: number; name: string } | null;
  preview: Array<{ label: string; text: string }>;
}

export interface SubmissionList {
  data: SubmissionItem[];
  meta: { pagination: { page: number; pageSize: number; total: number; pageCount: number }; truncated: boolean };
}

export interface SubmissionDetail extends Omit<SubmissionItem, 'preview'> {
  form: { id: number; name: string; slug: string };
  sourcePage: string | null;
  notes: Array<{ at: string; author: string; text: string }>;
  summary: Array<{ path: string; label: string; type: string; text: string }>;
  files: Array<{ ref: string; field: string; name: string; type: string; size: number }>;
}

/** Settings edited as JSON next to the definition (what PUT /forms/forms/:id takes). */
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

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const formatDate = (value: string | null | undefined) => (value ? dateTime.format(new Date(value)) : '—');

/** Strapi's error body: message and field errors (`path` arrays) as lines. */
export function errorLines(error: unknown): string[] {
  const body = (error as { response?: { data?: { error?: { message?: string; details?: { errors?: Array<{ path: string[]; message: string }> } } } } })?.response?.data?.error;
  if (!body) return [(error as Error)?.message ?? 'Request failed'];
  const fields = body.details?.errors ?? [];
  return [body.message ?? 'Request failed', ...fields.map((item) => `${item.path.length ? `/${item.path.join('/')}: ` : ''}${item.message}`)];
}

/** Saves a response blob as a file. */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
