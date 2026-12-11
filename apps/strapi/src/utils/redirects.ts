/**
 * Redirects (`api::redirect.redirect`, README "Redirects"): the rules the
 * site applies before its pages (apps/client/src/lib/redirects).
 *
 * Two Document Service middlewares:
 *
 * 1. On every create and update of a redirect: `from` and `to` normalized
 *    (`@cms/shared/redirects`), `to` required unless 410, `from` unique, no
 *    loop and no chain. Pointing at a path that is itself redirected
 *    (A → B while B → C) is collapsed to the end (A → C); one that is gone
 *    (B is 410) or would loop is refused with the reason on the field. Rules
 *    that pointed at the new rule's `from` (X → A) are moved to its target
 *    (X → C), so a request is never redirected twice.
 *
 * 2. On page, article and event writes: when a published version's URL
 *    changes (its slug, per locale), `old path → new path` (301) is added,
 *    and a rule whose `from` is now a live URL again is removed. Paths are
 *    the client's: `/<slug>` for pages (the home page, empty slug, is left
 *    out), `/articles/<slug>`, `/events/<slug>`, prefixed with `/<locale>`
 *    outside the default locale.
 */
import { errors } from '@strapi/utils';
import { contentPath, localizePath, type SearchContentType } from '@cms/shared/search';
import { isBarePath, normalizeRedirectFrom, normalizeRedirectTo, redirectTargetPath, type RedirectRule } from '@cms/shared/redirects';

export const REDIRECT_UID = 'api::redirect.redirect';

/** The types whose slug is a URL, and their path shape. */
export const SLUG_TYPES: Record<string, SearchContentType> = {
  'api::page.page': 'page',
  'api::article.article': 'article',
  'api::event.event': 'event',
};

/** The `type` enumeration's values (Strapi wants a letter before the digits), by status code. */
export const TYPE_VALUES = { 301: 'permanent_301', 302: 'temporary_302', 410: 'gone_410' } as const;
const GONE = TYPE_VALUES[410];

/** The stored value for `permanent_301`, `301` or 301 (imports may give the code); null when it is none of them. */
export function typeValue(input: unknown): string | null {
  const text = String(input ?? '').trim();
  const found = Object.entries(TYPE_VALUES).find(([code, value]) => text === code || text === value);
  return found ? found[1] : null;
}

const statusOf = (value: string) => Number(value.slice(-3)) as RedirectRule['type'];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

interface Row {
  id: number;
  documentId: string;
  from: string;
  to: string | null;
  type: string;
  enabled: boolean;
}

const FIELDS = ['id', 'documentId', 'from', 'to', 'type', 'enabled'];

function invalid(field: string, message: string): never {
  throw new errors.ValidationError(message, { errors: [{ path: [field], message, name: 'ValidationError' }] });
}

const rows = (strapi: Strapi, where: Record<string, unknown>): Promise<Row[]> =>
  strapi.db.query(REDIRECT_UID).findMany({ where, select: FIELDS, orderBy: { id: 'asc' } });

/** The enabled rules, compact: what `GET /api/redirects/table` returns. */
export async function redirectTable(strapi: Strapi): Promise<RedirectRule[]> {
  const enabled = await rows(strapi, { enabled: true });
  return enabled.map((row) => ({ from: row.from, to: row.type === GONE ? null : row.to, type: statusOf(row.type) }));
}

/** Enabled rules whose `to` is the site path `path` (with or without a query string or hash). */
async function rulesPointingAt(strapi: Strapi, path: string): Promise<Row[]> {
  const candidates = await rows(strapi, {
    enabled: true,
    $or: [{ to: path }, { to: { $startsWith: `${path}?` } }, { to: { $startsWith: `${path}#` } }],
  });
  return candidates.filter((row) => row.type !== GONE && redirectTargetPath(row.to) === path);
}

export interface PreparedRedirect {
  data: { from: string; to: string | null; type: string; enabled: boolean };
  /** Before the write: the rules that pointed at `from` now point where it goes. */
  collapseIncoming: (documentId: string | undefined) => Promise<void>;
}

/**
 * Checks a create or update (`data` merged over the stored rule) and returns
 * the values to store. Throws a ValidationError on the field at fault.
 */
export async function prepareRedirect(strapi: Strapi, input: Record<string, unknown>, documentId?: string): Promise<PreparedRedirect> {
  const current: Row | null = documentId ? await strapi.db.query(REDIRECT_UID).findOne({ where: { documentId }, select: FIELDS }) : null;
  const has = (key: string) => Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined;
  const merged = {
    from: has('from') ? input.from : current?.from,
    to: has('to') ? input.to : current?.to,
    type: typeValue(has('type') ? input.type : (current?.type ?? TYPE_VALUES[301])),
    enabled: has('enabled') ? input.enabled !== false && input.enabled !== 'false' : (current?.enabled ?? true),
  };

  const from = normalizeRedirectFrom(merged.from);
  if (!from.ok) invalid('from', from.error);
  if (!merged.type) invalid('type', 'Choose permanent_301 (moved for good), temporary_302 (moved for now) or gone_410.');

  let to: string | null = null;
  if (merged.type !== GONE) {
    const target = normalizeRedirectTo(merged.to);
    if (!target.ok) invalid('to', target.error);
    to = target.value;
  }

  const self = (row: Row) => documentId !== undefined && row.documentId === documentId;
  const taken = (await rows(strapi, { from: from.value })).find((row) => !self(row));
  if (taken) invalid('from', `${from.value} already has a redirect (to ${taken.to ?? 'gone, 410'}). Edit that one instead.`);

  let incoming: Row[] = [];
  if (merged.enabled && to !== null) {
    const targetPath = redirectTargetPath(to);
    if (targetPath === from.value) invalid('to', 'This redirect points to itself.');
    if (targetPath) {
      const next = (await rows(strapi, { from: targetPath, enabled: true })).find((row) => !self(row));
      if (next) {
        if (next.type === GONE) invalid('to', `${targetPath} is marked gone (410). Mark this path gone too, or send it elsewhere.`);
        if (!isBarePath(to)) invalid('to', `${targetPath} is itself redirected to ${next.to}. Point this redirect there directly.`);
        // A → B while B → C: A → C. (C is never redirected itself: there are no chains.)
        to = next.to;
        if (redirectTargetPath(to) === from.value) invalid('to', `${targetPath} redirects back to ${from.value}: this would make a loop.`);
      }
    }
    incoming = (await rulesPointingAt(strapi, from.value)).filter((row) => !self(row));
    const loop = incoming.find((row) => row.from === redirectTargetPath(to));
    if (loop) invalid('to', `${loop.from} already redirects to ${from.value}: this would make a loop. Remove or change that redirect first.`);
  }

  return {
    data: { from: from.value, to, type: merged.type!, enabled: merged.enabled },
    async collapseIncoming(savedId) {
      for (const row of incoming) {
        if (row.documentId === savedId || !isBarePath(row.to)) continue;
        await strapi.db.query(REDIRECT_UID).update({ where: { id: row.id }, data: { to } });
      }
    },
  };
}

/** The live URL of each published version of a document, by locale (the home page has none). */
export async function publishedPaths(strapi: Strapi, uid: string, documentId: string, defaultLocale: string): Promise<Map<string, string>> {
  const type = SLUG_TYPES[uid]!;
  const versions = (await strapi.db.query(uid).findMany({
    where: { documentId, publishedAt: { $notNull: true } },
    select: ['slug', 'locale'],
  })) as Array<{ slug?: string | null; locale?: string | null }>;
  const paths = new Map<string, string>();
  for (const { slug, locale } of versions) {
    if (typeof slug !== 'string' || !slug.trim()) continue;
    paths.set(locale ?? defaultLocale, localizePath(contentPath(type, slug.trim()), locale ?? defaultLocale, defaultLocale));
  }
  return paths;
}

/**
 * After a write: each locale whose URL changed gets `old → new`, and a rule
 * on a URL that is live again (new or renamed back) is removed. Through the
 * Document Service, so the checks above apply and the client is purged.
 */
export async function syncSlugRedirects(strapi: Strapi, before: Map<string, string>, after: Map<string, string>, label: string) {
  const redirects = strapi.documents(REDIRECT_UID);
  for (const [locale, path] of after) {
    const old = before.get(locale);
    if (old === path) continue;
    for (const row of await rows(strapi, { from: path })) {
      await redirects.delete({ documentId: row.documentId });
      strapi.log.info(`[redirects] ${path} is live again: its redirect is removed`);
    }
    if (!old) continue;
    const note = `Added when the slug changed (${label}, ${locale}).`;
    const [existing] = await rows(strapi, { from: old });
    if (existing) await redirects.update({ documentId: existing.documentId, data: { to: path, type: TYPE_VALUES[301], enabled: true, note } });
    else await redirects.create({ data: { from: old, to: path, type: TYPE_VALUES[301], enabled: true, note } });
    strapi.log.info(`[redirects] ${old} → ${path} (${label}, ${locale})`);
  }
}

async function defaultLocaleOf(strapi: Strapi): Promise<string> {
  try {
    return (await strapi.plugin('i18n')?.service('locales')?.getDefaultLocale?.()) || 'en';
  } catch {
    return 'en';
  }
}

const FIELD_HINTS: Record<string, string> = {
  from: 'The old path, e.g. /blog or /fr/blog (no host, no query string; the visitor’s query string is passed on).',
  to: 'Where it goes: a path such as /articles, or a full URL. Leave empty for gone_410.',
  type: 'permanent_301: moved for good. temporary_302: moved for now. gone_410: removed, the site shows a "gone" page.',
  enabled: 'Off: the rule is kept but not applied.',
};

/** bootstrap(): the hints under the fields in the Content Manager, where an admin has not written their own. */
export async function describeRedirectFields(strapi: Strapi): Promise<void> {
  const contentTypes = strapi.plugin('content-manager')?.service('content-types');
  const contentType = contentTypes?.findContentType(REDIRECT_UID);
  if (!contentType) return;
  const configuration = await contentTypes.findConfiguration(contentType);
  const metadatas = { ...configuration?.metadatas };
  let changed = false;
  for (const [field, hint] of Object.entries(FIELD_HINTS)) {
    const edit = metadatas[field]?.edit;
    if (!edit || edit.description) continue;
    metadatas[field] = { ...metadatas[field], edit: { ...edit, description: hint } };
    changed = true;
  }
  if (changed) await contentTypes.updateConfiguration(contentType, { metadatas });
}

/**
 * register(): both middlewares. No transaction around them: the purge of the
 * client (utils/revalidate.ts) would then wait for its commit and no longer
 * be done when the action returns. Instead, the rules pointing at a new
 * redirect are moved before it is written (they then go straight to its
 * target, which is right either way), and the slug redirects are written
 * after the page, article or event, each a document action of its own that
 * purges the client again.
 */
export function registerRedirects(strapi: Strapi) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  strapi.documents.use(async (context: any, next: () => Promise<any>) => {
    if (context.uid !== REDIRECT_UID || !['create', 'update'].includes(context.action)) return next();
    const documentId = context.action === 'update' ? context.params?.documentId : undefined;
    const prepared = await prepareRedirect(strapi, context.params?.data ?? {}, documentId);
    context.params = { ...context.params, data: { ...(context.params?.data ?? {}), ...prepared.data } };
    await prepared.collapseIncoming(documentId);
    return next();
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  strapi.documents.use(async (context: any, next: () => Promise<any>) => {
    if (!SLUG_TYPES[context.uid] || !['create', 'update', 'publish'].includes(context.action)) return next();
    const defaultLocale = await defaultLocaleOf(strapi);
    const knownId: string | undefined = context.params?.documentId;
    const before = knownId ? await publishedPaths(strapi, context.uid, knownId, defaultLocale) : new Map<string, string>();
    const result = await next();
    const documentId: string | undefined = knownId ?? result?.documentId ?? result?.entries?.[0]?.documentId;
    if (!documentId) return result;
    const after = await publishedPaths(strapi, context.uid, documentId, defaultLocale);
    try {
      await syncSlugRedirects(strapi, before, after, `${SLUG_TYPES[context.uid]} ${documentId}`);
    } catch (error) {
      // A path that cannot be a redirect (a page slug like "api"): publishing still succeeds.
      if (!(error instanceof errors.ValidationError)) throw error;
      strapi.log.warn(`[redirects] no redirect for ${context.uid} ${documentId}: ${error.message}`);
    }
    return result;
  });
}
