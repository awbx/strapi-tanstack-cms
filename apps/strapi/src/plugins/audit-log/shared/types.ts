/**
 * What the admin and the server exchange (`/audit-log/...` admin routes).
 * Times are ISO 8601 strings in UTC; the admin shows them in the browser's
 * time zone.
 */

export const PLUGIN_ID = 'audit-log';

export const AUDIT_LOG_UID = `plugin::${PLUGIN_ID}.log`;

/** Settings > Administration panel > Roles > Plugins > Audit log > Read. Super Admin has it. */
export const READ_ACTION = `plugin::${PLUGIN_ID}.read`;

/** Document Service actions, the admin account events (login, logout), and reads, exports and downloads of private data (form submissions). */
export const AUDIT_ACTIONS = ['create', 'update', 'delete', 'publish', 'unpublish', 'discardDraft', 'login', 'login-failed', 'logout', 'read', 'export', 'download'] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/**
 * admin: an admin panel user. api-token: a request with an API token.
 * user: a signed-in site user (users-permissions). public: a request
 * without credentials. system: no request (cron, scheduled publish, scripts).
 */
export const ACTOR_TYPES = ['admin', 'api-token', 'user', 'public', 'system'] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

export interface AuditItem {
  id: number;
  at: string;
  action: AuditAction;
  actorType: ActorType;
  actorId: string | null;
  /** "Ada Admin (ada@example.com)", "api token Preview", "system". */
  actor: string;
  /** `api::article.article`, `plugin::upload.file`, `admin::user`, `admin::role`. */
  contentType: string | null;
  /** The content type's display name. */
  typeLabel: string | null;
  /** documentId of an entry; the numeric id of a media file, admin user or role. */
  entryId: string | null;
  /** `*` when the action applied to every locale. */
  locale: string | null;
  /** The entry's title (Content Manager main field) when it was logged. */
  label: string | null;
  /** Updates: the names of the fields that changed (never their values). */
  changedFields: string[] | null;
  ip: string | null;
  /** Admin path of the entry (null once it is deleted). */
  url: string | null;
}

/** GET /audit-log/logs */
export interface AuditList {
  data: AuditItem[];
  meta: { pagination: { page: number; pageSize: number; total: number; pageCount: number } };
}

/** Query of GET /audit-log/logs and /audit-log/logs/export.csv. */
export interface AuditQuery {
  page?: string;
  pageSize?: string;
  /** `system`, `public`, or `<type>:<id>` (e.g. `admin:1`, `api-token:3`). */
  actor?: string;
  action?: string;
  contentType?: string;
  /** ISO 8601 date-times, inclusive. */
  from?: string;
  to?: string;
}

/** GET /audit-log/filters: the values the filters can take. */
export interface AuditFilters {
  actors: Array<{ value: string; label: string }>;
  actions: AuditAction[];
  contentTypes: Array<{ value: string; label: string }>;
}
