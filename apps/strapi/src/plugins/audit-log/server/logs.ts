/**
 * Reading the log (admin page, widget, CSV export) and the retention purge.
 */
import { errors } from '@strapi/utils';

import { ACTOR_TYPES, AUDIT_ACTIONS, AUDIT_LOG_UID, type AuditFilters, type AuditItem, type AuditList, type AuditQuery } from '../shared/types';
import { toCsv } from './csv';
import type { AuditConfig } from './recorder';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

interface Row {
  id: number;
  at: string | Date;
  action: string;
  actorType: AuditItem['actorType'];
  actorId: string | null;
  actorLabel: string | null;
  contentType: string | null;
  entryRef: string | null;
  entryLocale: string | null;
  label: string | null;
  changedFields: string[] | null;
  ip: string | null;
}

const DAY = 24 * 60 * 60 * 1000;
/** Rows one export holds at most (newest first). */
export const EXPORT_LIMIT = 50_000;
const TABLE = 'audit_logs';

const OTHER_TYPES: Record<string, string> = {
  'plugin::upload.file': 'Media file',
  'admin::user': 'Admin user',
  'admin::role': 'Admin role',
};

export default ({ strapi }: { strapi: Strapi }) => {
  const rows = () => strapi.db.query(AUDIT_LOG_UID);
  const config = () => strapi.config.get('plugin::audit-log') as AuditConfig;

  const typeLabel = (uid: string | null) => (uid ? (OTHER_TYPES[uid] ?? strapi.contentTypes[uid]?.info?.displayName ?? uid) : null);

  /** Where the entry is in the admin (react-router path), while it exists. */
  function urlOf(row: Row): string | null {
    const { contentType: uid, entryRef: id, entryLocale: locale } = row;
    if (!uid || row.action === 'delete') return null;
    if (uid === 'plugin::upload.file') return '/plugins/upload';
    if (uid === 'admin::user') return id ? `/settings/users/${id}` : null;
    if (uid === 'admin::role') return id ? `/settings/roles/${id}` : null;
    const model = strapi.contentTypes[uid];
    if (!model || !uid.startsWith('api::')) return null;
    const query = locale && locale !== '*' ? `?plugins[i18n][locale]=${encodeURIComponent(locale)}` : '';
    if (model.kind === 'singleType') return `/content-manager/single-types/${uid}${query}`;
    return id ? `/content-manager/collection-types/${uid}/${id}${query}` : null;
  }

  const toItem = (row: Row): AuditItem => ({
    id: row.id,
    at: new Date(row.at).toISOString(),
    action: row.action as AuditItem['action'],
    actorType: row.actorType,
    actorId: row.actorId ?? null,
    actor: row.actorLabel ?? row.actorType,
    contentType: row.contentType ?? null,
    typeLabel: typeLabel(row.contentType),
    entryId: row.entryRef ?? null,
    locale: row.entryLocale ?? null,
    label: row.label ?? null,
    changedFields: Array.isArray(row.changedFields) ? row.changedFields : null,
    ip: row.ip ?? null,
    url: urlOf(row),
  });

  function date(value: unknown, name: string): Date | undefined {
    if (value === undefined || value === '') return undefined;
    const parsed = new Date(String(value));
    if (Number.isNaN(parsed.getTime())) throw new errors.ValidationError(`${name} must be an ISO 8601 date.`);
    return parsed;
  }

  /** The query's filters as a `where`. */
  function whereOf(query: AuditQuery): Record<string, unknown> {
    const where: Record<string, unknown> = {};
    if (query.actor) {
      const [type, ...rest] = String(query.actor).split(':');
      if (!(ACTOR_TYPES as readonly string[]).includes(type)) throw new errors.ValidationError('Unknown actor.');
      where.actorType = type;
      if (rest.length) where.actorId = rest.join(':');
    }
    if (query.action) {
      if (!(AUDIT_ACTIONS as readonly string[]).includes(String(query.action))) throw new errors.ValidationError('Unknown action.');
      where.action = query.action;
    }
    if (query.contentType) where.contentType = String(query.contentType);
    const from = date(query.from, 'from');
    const to = date(query.to, 'to');
    if (from || to) where.at = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
    return where;
  }

  const ORDER = [{ at: 'desc' }, { id: 'desc' }];

  return {
    toItem,

    async list(query: AuditQuery = {}): Promise<AuditList> {
      const where = whereOf(query);
      const pageSize = Math.min(Math.max(Number.parseInt(String(query.pageSize ?? '20'), 10) || 20, 1), 100);
      const page = Math.max(Number.parseInt(String(query.page ?? '1'), 10) || 1, 1);
      const [found, total] = await Promise.all([
        rows().findMany({ where, orderBy: ORDER, limit: pageSize, offset: (page - 1) * pageSize }),
        rows().count({ where }),
      ]);
      return { data: (found as Row[]).map(toItem), meta: { pagination: { page, pageSize, total, pageCount: Math.ceil(total / pageSize) } } };
    },

    /** The actors, actions and content types the filters offer (what the log holds). */
    async filters(): Promise<AuditFilters> {
      const actorRows: Array<{ actor_type: string; actor_id: string | null; actor_label: string | null }> = await strapi.db
        .getConnection(TABLE)
        .distinct('actor_type', 'actor_id', 'actor_label')
        .limit(1000);
      const actors = new Map<string, string>();
      for (const row of actorRows) {
        const value = row.actor_id ? `${row.actor_type}:${row.actor_id}` : row.actor_type;
        if (!actors.has(value)) actors.set(value, row.actor_label ?? row.actor_type);
      }
      const typeRows: Array<{ content_type: string | null }> = await strapi.db.getConnection(TABLE).distinct('content_type');
      const contentTypes = typeRows
        .map((row) => row.content_type)
        .filter((uid): uid is string => Boolean(uid))
        .map((uid) => ({ value: uid, label: typeLabel(uid)! }))
        .sort((a, b) => a.label.localeCompare(b.label));
      return {
        actors: [...actors].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)),
        actions: [...AUDIT_ACTIONS],
        contentTypes,
      };
    },

    /** The filtered log as CSV, newest first, at most EXPORT_LIMIT rows. */
    async exportCsv(query: AuditQuery = {}): Promise<string> {
      const found: Row[] = await rows().findMany({ where: whereOf(query), orderBy: ORDER, limit: EXPORT_LIMIT });
      const items = found.map(toItem);
      return toCsv(
        ['time', 'actor', 'actor_type', 'actor_id', 'action', 'content_type', 'type', 'entry_id', 'locale', 'entry', 'changed_fields', 'ip'],
        items.map((i) => [i.at, i.actor, i.actorType, i.actorId, i.action, i.contentType, i.typeLabel, i.entryId, i.locale, i.label, i.changedFields, i.ip]),
      );
    },

    /** Deletes rows older than the retention (AUDIT_LOG_RETENTION_DAYS). Returns how many. */
    async purge(now = new Date()): Promise<number> {
      const days = config().retentionDays;
      if (!days || days <= 0) return 0;
      const { count } = await rows().deleteMany({ where: { at: { $lt: new Date(now.getTime() - days * DAY) } } });
      if (count) strapi.log.info(`[audit-log] purged ${count} row(s) older than ${days} days`);
      return count;
    },
  };
};
