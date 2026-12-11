/**
 * Document Service middleware: records create, update, delete, publish,
 * unpublish and discardDraft (and clone, as a create) on the project's own
 * content types (`api::*`). Bulk actions in the Content Manager call the
 * Document Service once per document, so they are recorded per document.
 *
 * Reads it adds: for an update, the entry before and after (only the fields
 * the update sent); for delete / publish / unpublish / discardDraft, its
 * title. Creates add none. A failure here is logged and the action goes on.
 */
import { errors } from '@strapi/utils';

import { AUDIT_LOG_UID } from '../shared/types';
import { changedFields, comparableKeys, populateFor, type GetModel } from './diff';
import type { Actor } from './recorder';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Context = { uid: string; action: string; params?: any };

const ACTIONS = new Set(['create', 'update', 'delete', 'publish', 'unpublish', 'discardDraft', 'clone']);
const CACHE_MS = 60_000;

interface Pending {
  uid: string;
  action: string;
  actor: Actor;
  at: Date;
  documentId: string | null;
  locale: string | null;
  keys: string[];
  before: Record<string, unknown> | null;
  label: unknown;
}

export function registerDocumentAudit(strapi: Strapi) {
  const recorder = () => strapi.plugin('audit-log').service('recorder');
  const getModel: GetModel = (uid) => strapi.getModel(uid);
  const mainFields = new Map<string, { field: string | null; until: number }>();
  let defaultLocale: { code: string | null; until: number } | null = null;

  const isLocalized = (uid: string) => Boolean(strapi.contentTypes[uid]?.pluginOptions?.i18n?.localized) && Boolean(strapi.plugin('i18n'));
  const hasDrafts = (uid: string) => Boolean(strapi.contentTypes[uid]?.options?.draftAndPublish);

  /** The field the Content Manager shows as the entry's title, else a common one. */
  async function mainField(uid: string): Promise<string | null> {
    const cached = mainFields.get(uid);
    if (cached && cached.until > Date.now()) return cached.field;
    let field: string | undefined;
    try {
      const contentTypes = strapi.plugin('content-manager').service('content-types');
      field = (await contentTypes.findConfiguration(contentTypes.findContentType(uid)))?.settings?.mainField;
    } catch {
      field = undefined;
    }
    const attributes = strapi.contentTypes[uid]?.attributes ?? {};
    const name = [field, 'title', 'name', 'shortName', 'slug'].find((f) => f && f !== 'id' && attributes[f] && ['string', 'text', 'uid', 'email', 'enumeration'].includes(attributes[f].type)) ?? null;
    mainFields.set(uid, { field: name, until: Date.now() + CACHE_MS });
    return name;
  }

  async function localeOf(uid: string, locale: unknown): Promise<string | null> {
    if (!isLocalized(uid)) return null;
    if (typeof locale === 'string' && locale) return locale;
    if (!defaultLocale || defaultLocale.until < Date.now()) {
      const code = await strapi.plugin('i18n').service('locales').getDefaultLocale();
      defaultLocale = { code: code ?? null, until: Date.now() + CACHE_MS };
    }
    return defaultLocale.code;
  }

  const where = (uid: string, documentId: string, locale: string | null, draft: boolean) => ({
    documentId,
    ...(locale && locale !== '*' ? { locale } : {}),
    ...(draft && hasDrafts(uid) ? { publishedAt: null } : {}),
  });

  /** The draft (or only) version with the fields to compare, through the query engine (no other middleware runs). */
  async function readVersion(uid: string, documentId: string, locale: string | null, keys: string[]) {
    const { populate } = strapi.get('query-params').transform(uid, { populate: populateFor(getModel, uid, keys) });
    return strapi.db.query(uid).findOne({ where: where(uid, documentId, locale, true), populate });
  }

  async function readLabel(uid: string, documentId: string, locale: string | null): Promise<unknown> {
    const field = await mainField(uid);
    if (!field) return null;
    const row = await strapi.db.query(uid).findOne({ where: where(uid, documentId, locale, false), select: [field] });
    return row?.[field] ?? null;
  }

  async function before(context: Context): Promise<Pending | null> {
    const { uid, action } = context;
    if (!ACTIONS.has(action) || !uid.startsWith('api::')) return null;
    const rec = recorder();
    const actor: Actor = rec.actor();
    if (!rec.shouldRecord(uid, actor)) return null;
    const params = context.params ?? {};
    const documentId: string | null = typeof params.documentId === 'string' ? params.documentId : null;
    const pending: Pending = { uid, action, actor, at: new Date(), documentId, locale: null, keys: [], before: null, label: null };
    if (action === 'create' || action === 'clone' || !documentId) return pending;
    pending.locale = await localeOf(uid, params.locale);
    if (action === 'update') {
      pending.keys = comparableKeys(getModel, uid, Object.keys(params.data ?? {}));
      pending.before = await readVersion(uid, documentId, pending.locale, pending.keys);
    } else if (!rec.isPrivate(uid)) {
      // Before the action: a deleted entry has no title afterwards.
      pending.label = await readLabel(uid, documentId, pending.locale);
    }
    return pending;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function after(pending: Pending, result: any) {
    const rec = recorder();
    const hidden = rec.isPrivate(pending.uid);
    const field = hidden ? null : await mainField(pending.uid);
    let { action, documentId, locale, label } = pending;
    let changed: string[] | null = null;

    if (action === 'create' || action === 'clone') {
      const entry = action === 'clone' ? result?.entries?.[0] : result;
      if (!entry) return;
      action = 'create';
      documentId = result?.documentId ?? entry.documentId ?? null;
      locale = isLocalized(pending.uid) ? (entry.locale ?? null) : null;
      label = field ? entry[field] : null;
    } else if (action === 'update') {
      if (!result || !documentId) return;
      const now = await readVersion(pending.uid, documentId, locale, pending.keys);
      label = field ? (now?.[field] ?? result[field]) : null;
      if (pending.before) {
        changed = changedFields(getModel, pending.uid, pending.keys, pending.before, now);
        // Saved without a change (the Content Manager's Publish saves first): nothing to record.
        if (!changed.length) return;
      } else {
        // Saving a locale that did not exist yet creates it.
        action = 'create';
      }
    } else if (Array.isArray(result?.entries) && result.entries.length === 0) {
      // Nothing was published, unpublished, discarded or deleted.
      return;
    }

    await rec.record({ action, actor: pending.actor, at: pending.at, contentType: pending.uid, entryId: documentId, locale, label: hidden ? null : label, changedFields: changed });
  }

  strapi.documents.use(async (context: Context, next: () => Promise<unknown>) => {
    if (!ACTIONS.has(context.action)) return next();
    // The log is read-only: the plugin writes it with the query engine, never
    // through the Document Service (a super admin could otherwise edit it
    // with the Content Manager API).
    if (context.uid === AUDIT_LOG_UID) throw new errors.ForbiddenError('The audit log is read-only.');
    let pending: Pending | null = null;
    try {
      pending = await before(context);
    } catch (error) {
      strapi.log.warn(`[audit-log] ${context.action} ${context.uid}: ${(error as Error).message}`);
    }
    const result = await next();
    if (pending) {
      try {
        await after(pending, result);
      } catch (error) {
        strapi.log.warn(`[audit-log] ${context.action} ${context.uid} not recorded: ${(error as Error).message}`);
      }
    }
    return result;
  });
}
