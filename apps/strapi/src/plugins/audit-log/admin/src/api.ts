import type { AuditAction, AuditQuery } from '../../shared/types';

export const ACTION_LABELS: Record<AuditAction, string> = {
  create: 'Created',
  update: 'Updated',
  delete: 'Deleted',
  publish: 'Published',
  unpublish: 'Unpublished',
  discardDraft: 'Discarded draft',
  login: 'Signed in',
  'login-failed': 'Sign-in failed',
  logout: 'Signed out',
  read: 'Viewed',
  export: 'Exported',
  download: 'Downloaded',
};

export const ACTION_VARIANTS: Record<AuditAction, 'neutral' | 'secondary' | 'alternative' | 'warning' | 'success' | 'danger'> = {
  create: 'secondary',
  update: 'neutral',
  delete: 'danger',
  publish: 'success',
  unpublish: 'warning',
  discardDraft: 'warning',
  login: 'alternative',
  'login-failed': 'danger',
  logout: 'alternative',
  read: 'neutral',
  export: 'warning',
  download: 'warning',
};

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

/** An ISO time in the browser's time zone. */
export const formatTime = (iso: string) => dateTime.format(new Date(iso));

/** "3 min ago", "2 days ago". */
export function relative(iso: string, now = Date.now()): string {
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' });
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 48) return rtf.format(hours, 'hour');
  return rtf.format(Math.round(hours / 24), 'day');
}

/** `YYYY-MM-DD` (a day in the URL) to a local Date, and back. */
export function parseDay(day: string | undefined): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? '');
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : undefined;
}

export const formatDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** The page's URL query (days in the browser's time zone) as the server's query (ISO instants). */
export function serverQuery(query: AuditQuery, withPage = true): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of ['actor', 'action', 'contentType'] as const) if (query[key]) params.set(key, query[key]!);
  const from = parseDay(query.from);
  if (from) params.set('from', from.toISOString());
  const to = parseDay(query.to);
  if (to) params.set('to', new Date(to.getFullYear(), to.getMonth(), to.getDate(), 23, 59, 59, 999).toISOString());
  if (withPage) {
    params.set('page', query.page ?? '1');
    params.set('pageSize', query.pageSize ?? '20');
  }
  return params;
}
