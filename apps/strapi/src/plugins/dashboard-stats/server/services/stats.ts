/**
 * The numbers behind each widget. Every query is an aggregate (COUNT, SUM,
 * GROUP BY) or a short ordered list (LIMIT); no table is read whole. Daily
 * series are one GROUP BY per table over the last 30 days.
 *
 * Draft & publish: a localized entry has a draft row and, once published, a
 * published row. Counts are per entry (document × locale) and classified as
 * Strapi's own "Entries" widget does: never published, published, or
 * modified (the draft changed after publishing).
 */
import { AUTH_FEATURES } from '@cms/shared';

import type {
  ActivityStats,
  BrokenNavItem,
  ContentStats,
  ContentTypeStats,
  EntryStatus,
  EventItem,
  EventsStats,
  HealthStats,
  InboxStats,
  LocaleInfo,
  MediaKind,
  MediaStats,
  MessageStatus,
  ProviderCount,
  RecentEdit,
  StatusCounts,
  SystemStats,
  UsersStats,
} from '../../shared/types';
import { UID } from '../../shared/widgets';
import type { Scope } from '../access';
import { DAY_MS, countOf, dailyCounts, iso, sumSeries, time, windowStart, client, type Knex, type Strapi } from '../sql';

const RECENT = 5;
const AUTH_IDENTITY = 'plugin::auth-extras.auth-identity';
const NEWSLETTER_SUBSCRIBER = 'api::newsletter-subscriber.newsletter-subscriber';
const NAVIGATION_ITEM = 'plugin::navigation.navigation-item';
/** Alternative text ending in one of these, without a space, is a file name, not a description. */
const IMAGE_EXTENSIONS = ['avif', 'bmp', 'gif', 'heic', 'heif', 'ico', 'jfif', 'jpg', 'jpeg', 'png', 'svg', 'tif', 'tiff', 'webp'];

export const listUrl = (uid: string) => `/content-manager/collection-types/${uid}`;
export const entryUrl = (uid: string, documentId: string, locale?: string | null) =>
  `${listUrl(uid)}/${documentId}${locale ? `?plugins[i18n][locale]=${encodeURIComponent(locale)}` : ''}`;

/** Default site routes the navigation check knows (see config `siteRoutes`). */
export const DEFAULT_SITE_ROUTES = ['/', '/articles', '/articles/:article', '/events', '/events/:event', '/auth/*', '/account', '/account/*', '/:page'];

export default ({ strapi }: { strapi: Strapi }) => {
  const knex = (): Knex => strapi.db.connection;
  const model = (uid: string) => strapi.contentType(uid);
  const table = (uid: string): string => strapi.db.metadata.get(uid).tableName;
  const column = (uid: string, attribute: string): string => strapi.db.metadata.get(uid).attributes[attribute]?.columnName ?? attribute;
  const label = (uid: string): string => model(uid).info.pluralName.replace(/^\w/, (c: string) => c.toUpperCase()).replace(/-/g, ' ');
  const hasDraftAndPublish = (uid: string) => model(uid).options?.draftAndPublish === true;
  const isLocalized = (uid: string) => model(uid).pluginOptions?.i18n?.localized === true;
  /** The latest version of every entry: draft rows (or every row without draft & publish). */
  const latest = (uid: string) => {
    const query = knex()(table(uid));
    return hasDraftAndPublish(uid) ? query.whereNull('published_at') : query;
  };
  /** The query engine's `where` for the latest version (component and media filters join for us). */
  const latestWhere = (uid: string, where: Record<string, unknown> = {}) =>
    hasDraftAndPublish(uid) ? { publishedAt: null, ...where } : where;
  const count = (uid: string, where: Record<string, unknown>): Promise<number> => strapi.db.query(uid).count({ where });

  async function locales(): Promise<LocaleInfo[]> {
    const i18n = strapi.plugin('i18n');
    if (!i18n) return [];
    const [all, defaultCode] = await Promise.all([i18n.service('locales').find(), i18n.service('locales').getDefaultLocale()]);
    return all
      .map((l: { code: string; name: string }) => ({ code: l.code, name: l.name, isDefault: l.code === defaultCode }))
      .sort((a: LocaleInfo, b: LocaleInfo) => Number(b.isDefault) - Number(a.isDefault) || a.code.localeCompare(b.code));
  }

  const BUCKET = `CASE
      WHEN MAX(CASE WHEN published_at IS NOT NULL THEN 1 ELSE 0 END) = 0 THEN 'draft'
      WHEN MAX(CASE WHEN published_at IS NULL THEN updated_at END) = MAX(CASE WHEN published_at IS NOT NULL THEN updated_at END) THEN 'published'
      ELSE 'modified'
    END`;

  async function statusByLocale(uid: string): Promise<Array<{ locale: string | null } & StatusCounts>> {
    const k = knex();
    if (!hasDraftAndPublish(uid)) {
      const rows = await k(table(uid)).select('locale').count({ entries: '*' }).groupBy('locale');
      return rows.map((r: { locale: string | null; entries: number | string }) => {
        const entries = Number(r.entries);
        return { locale: r.locale, entries, published: entries, draft: 0, modified: 0 };
      });
    }
    // One row per entry with its bucket, then one row per locale.
    const classified = k(table(uid)).select('document_id', 'locale').select(k.raw(`${BUCKET} AS bucket`)).groupBy('document_id', 'locale');
    const rows = await k
      .from(classified.as('classified'))
      .select('locale')
      .select(
        k.raw(`COUNT(*) AS entries,
          SUM(CASE WHEN bucket = 'draft' THEN 1 ELSE 0 END) AS draft,
          SUM(CASE WHEN bucket = 'published' THEN 1 ELSE 0 END) AS published,
          SUM(CASE WHEN bucket = 'modified' THEN 1 ELSE 0 END) AS modified`),
      )
      .groupBy('locale');
    return rows.map((r: Record<string, unknown>) => ({
      locale: (r.locale as string) ?? null,
      entries: Number(r.entries) || 0,
      draft: Number(r.draft) || 0,
      published: Number(r.published) || 0,
      modified: Number(r.modified) || 0,
    }));
  }

  async function content({ types = [] }: Scope): Promise<ContentStats> {
    const k = knex();
    const result = await Promise.all(
      types.map(async (uid): Promise<ContentTypeStats> => {
        const [rows, documents] = await Promise.all([
          statusByLocale(uid),
          k(table(uid)).countDistinct({ n: 'document_id' }).first(),
        ]);
        const totals: StatusCounts = { entries: 0, published: 0, draft: 0, modified: 0 };
        const byLocale: Record<string, StatusCounts> = {};
        for (const { locale, ...counts } of rows) {
          for (const key of Object.keys(totals) as Array<keyof StatusCounts>) totals[key] += counts[key];
          if (locale) byLocale[locale] = counts;
        }
        return {
          uid,
          label: label(uid),
          listUrl: listUrl(uid),
          draftAndPublish: hasDraftAndPublish(uid),
          localized: isLocalized(uid),
          documents: Number(documents?.n) || 0,
          ...totals,
          byLocale,
        };
      }),
    );
    return { locales: await locales(), types: result };
  }

  /** The field an entry is listed by (its title). */
  const TITLE_FIELDS: Record<string, string> = {
    [UID.article]: 'title',
    [UID.event]: 'title',
    [UID.page]: 'shortName',
    [UID.category]: 'name',
  };

  async function adminNames(ids: number[]): Promise<Map<number, string>> {
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length) return new Map();
    const users = await strapi.db.query('admin::user').findMany({
      where: { id: { $in: unique } },
      select: ['id', 'firstname', 'lastname', 'username', 'email'],
    });
    return new Map(
      users.map((u: { id: number; firstname?: string; lastname?: string; username?: string; email?: string }) => [
        u.id,
        [u.firstname, u.lastname].filter(Boolean).join(' ') || u.username || u.email || `#${u.id}`,
      ]),
    );
  }

  async function recentEdits(types: string[]): Promise<RecentEdit[]> {
    const k = knex();
    const perType = await Promise.all(
      types.map(async (uid) => {
        const titleColumn = column(uid, TITLE_FIELDS[uid] ?? 'documentId');
        const rows = await latest(uid)
          .select('document_id', 'locale', 'updated_at', 'updated_by_id', `${titleColumn} as title`)
          .orderBy('updated_at', 'desc')
          .limit(RECENT);
        return rows.map((r: Record<string, unknown>) => ({ uid, ...r }));
      }),
    );
    const recent = perType
      .flat()
      .sort((a, b) => time(b.updated_at) - time(a.updated_at))
      .slice(0, RECENT);

    // Draft & publish status: compare with the published version of the same entries.
    const published = new Map<string, number>();
    await Promise.all(
      types
        .filter((uid) => hasDraftAndPublish(uid))
        .map(async (uid) => {
          const ids = recent.filter((r) => r.uid === uid).map((r) => r.document_id as string);
          if (!ids.length) return;
          const rows = await k(table(uid)).select('document_id', 'locale', 'updated_at').whereNotNull('published_at').whereIn('document_id', ids);
          for (const row of rows) published.set(`${uid}:${row.document_id}:${row.locale}`, time(row.updated_at));
        }),
    );
    const editors = await adminNames(recent.map((r) => Number(r.updated_by_id)));

    return recent.map((r) => {
      const uid = r.uid as string;
      let status: EntryStatus | null = null;
      if (hasDraftAndPublish(uid)) {
        const publishedAt = published.get(`${uid}:${r.document_id}:${r.locale}`);
        status = publishedAt === undefined ? 'draft' : publishedAt === time(r.updated_at) ? 'published' : 'modified';
      }
      return {
        uid,
        typeLabel: model(uid).info.displayName,
        documentId: r.document_id as string,
        locale: (r.locale as string) ?? null,
        title: r.title ? String(r.title) : '',
        updatedAt: iso(r.updated_at) ?? '',
        editor: editors.get(Number(r.updated_by_id)) ?? null,
        status,
        url: entryUrl(uid, r.document_id as string, r.locale as string),
      };
    });
  }

  async function activity({ types = [] }: Scope): Promise<ActivityStats> {
    const perType = await Promise.all(
      types.map(async (uid) => {
        const [created, updated, published] = await Promise.all([
          dailyCounts(strapi, latest(uid), 'created_at'),
          // Edited after creation: the entry's last edit (Strapi keeps no edit history in CE).
          dailyCounts(strapi, latest(uid).whereRaw('updated_at <> created_at'), 'updated_at'),
          hasDraftAndPublish(uid) ? dailyCounts(strapi, knex()(table(uid)).whereNotNull('published_at'), 'published_at') : null,
        ]);
        return { created, updated, published };
      }),
    );
    const created = sumSeries(perType.map((t) => t.created));
    const updated = sumSeries(perType.map((t) => t.updated));
    const published = sumSeries(perType.map((t) => t.published).filter(Boolean));
    const total = (s: { values: number[] }) => s.values.reduce((a, b) => a + b, 0);
    return {
      days: created.values.length,
      created,
      updated,
      published,
      totals: { created: total(created), updated: total(updated), published: total(published) },
      recent: await recentEdits(types),
    };
  }

  async function events(): Promise<EventsStats> {
    const uid = UID.event;
    const now = new Date();
    const k = knex();
    const start = column(uid, 'startDate');
    const end = column(uid, 'endDate');
    const finish = `COALESCE(${end}, ${start})`;
    const docs = (query: Knex) => query.countDistinct({ n: 'document_id' }).first().then((r: { n: unknown }) => Number(r?.n) || 0);
    const [upcoming, ongoing, past, unscheduled, defaultLocale] = await Promise.all([
      docs(latest(uid).where(start, '>', now)),
      docs(latest(uid).where(start, '<=', now).whereRaw(`${finish} >= ?`, [now])),
      docs(latest(uid).whereRaw(`${finish} < ?`, [now])),
      docs(latest(uid).whereNull(start)),
      strapi.plugin('i18n')?.service('locales').getDefaultLocale(),
    ]);

    // The next events, one row per document (the default locale's when there is one).
    const rows = await latest(uid)
      .select('document_id', 'locale', 'title', 'location', column(uid, 'eventStatus'), k.raw(`${start} AS start_date`), k.raw(`${end} AS end_date`))
      .whereRaw(`${finish} >= ?`, [now])
      .orderBy(start, 'asc')
      .limit(RECENT * 4);
    const byDocument = new Map<string, Record<string, unknown>>();
    for (const row of rows) {
      const seen = byDocument.get(row.document_id);
      if (!seen || (row.locale === defaultLocale && seen.locale !== defaultLocale)) byDocument.set(row.document_id, row);
    }
    const nextRows = [...byDocument.values()].sort((a, b) => time(a.start_date) - time(b.start_date)).slice(0, RECENT);
    const publishedRows = nextRows.length
      ? await k(table(uid)).select('document_id', 'locale').whereNotNull('published_at').whereIn('document_id', nextRows.map((r) => r.document_id))
      : [];
    const published = new Set(publishedRows.map((r: { document_id: string; locale: string }) => `${r.document_id}:${r.locale}`));
    const statusColumn = column(uid, 'eventStatus');

    const next: EventItem[] = nextRows.map((r) => ({
      documentId: r.document_id as string,
      title: String(r.title ?? ''),
      startDate: iso(r.start_date),
      endDate: iso(r.end_date),
      location: (r.location as string) || null,
      locale: (r.locale as string) ?? null,
      published: published.has(`${r.document_id}:${r.locale}`),
      cancelled: r[statusColumn] === 'cancelled',
      url: entryUrl(uid, r.document_id as string, r.locale as string),
    }));
    return { upcoming, ongoing, past, unscheduled, next, listUrl: listUrl(uid) };
  }

  /** Contact messages and leads by `inboxStatus` (column `inbox_status`), read back as `status`. */
  async function inbox({ leads }: Scope): Promise<InboxStats> {
    const uid = UID.contactMessage;
    const k = knex();
    const weekAgo = new Date(Date.now() - 7 * DAY_MS);
    const notSpam = (query: Knex) => query.where((q: Knex) => q.whereNull('inbox_status').orWhereNot('inbox_status', 'spam'));
    const [statusRows, newThisWeek, series, latestRows] = await Promise.all([
      k(table(uid)).select('inbox_status as status').count({ n: '*' }).groupBy('inbox_status'),
      countOf(notSpam(k(table(uid))).where('created_at', '>=', weekAgo)),
      dailyCounts(strapi, notSpam(k(table(uid))), 'created_at'),
      notSpam(k(table(uid)))
        .select('document_id', 'subject', 'name', 'created_at', 'inbox_status as status')
        .orderBy('created_at', 'desc')
        .limit(RECENT),
    ]);
    const byStatus: Record<MessageStatus, number> = { new: 0, read: 0, answered: 0, spam: 0 };
    for (const row of statusRows) {
      const status = (row.status ?? 'new') as MessageStatus;
      if (status in byStatus) byStatus[status] += Number(row.n) || 0;
    }

    let leadStats: InboxStats['leads'] = null;
    if (leads) {
      const leadUid = UID.leadFormSubmission;
      const [rows, leadsThisWeek] = await Promise.all([
        k(table(leadUid)).select('inbox_status as status').count({ n: '*' }).groupBy('inbox_status'),
        countOf(k(table(leadUid)).where('created_at', '>=', weekAgo)),
      ]);
      const leadByStatus: Record<string, number> = {};
      let total = 0;
      for (const row of rows) {
        const n = Number(row.n) || 0;
        leadByStatus[row.status ?? 'unset'] = (leadByStatus[row.status ?? 'unset'] ?? 0) + n;
        total += n;
      }
      leadStats = { total, newThisWeek: leadsThisWeek, byStatus: leadByStatus, listUrl: listUrl(leadUid) };
    }

    return {
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      byStatus,
      newThisWeek,
      series,
      latest: latestRows.map((r: Record<string, unknown>) => ({
        documentId: r.document_id as string,
        subject: String(r.subject ?? ''),
        name: String(r.name ?? ''),
        createdAt: iso(r.created_at) ?? '',
        status: ((r.status as string) ?? 'new') as MessageStatus,
        url: entryUrl(uid, r.document_id as string),
      })),
      listUrl: listUrl(uid),
      leads: leadStats,
    };
  }

  /** Newsletter subscribers by status (the newsletter-subscriber type); null without it. */
  async function newsletterSubscribers(): Promise<UsersStats['subscribers']> {
    const service = strapi.contentTypes[NEWSLETTER_SUBSCRIBER] ? strapi.service(NEWSLETTER_SUBSCRIBER) : null;
    if (!service?.counts) return null;
    const counts = await service.counts();
    return { subscribed: counts.subscribed, pending: counts.pending, listUrl: listUrl(NEWSLETTER_SUBSCRIBER) };
  }

  async function identities(): Promise<ProviderCount[] | null> {
    if (!strapi.contentTypes[AUTH_IDENTITY]) return null;
    const meta = strapi.db.metadata.get(AUTH_IDENTITY);
    const link = meta.attributes.user?.joinTable;
    const k = knex();
    const query = link
      ? k(`${meta.tableName} as i`)
          .join(`${link.name} as l`, `l.${link.joinColumn.name}`, 'i.id')
          .select('i.provider as provider')
          .countDistinct({ n: `l.${link.inverseJoinColumn.name}` })
          .groupBy('i.provider')
      : k(meta.tableName).select('provider').count({ n: '*' }).groupBy('provider');
    const rows = await query;
    return rows
      .map((r: { provider: string; n: unknown }) => ({ provider: r.provider, users: Number(r.n) || 0 }))
      .sort((a: ProviderCount, b: ProviderCount) => b.users - a.users);
  }

  async function users(): Promise<UsersStats> {
    const uid = UID.user;
    const k = knex();
    const t = table(uid);
    const now = Date.now();
    const [total, newThisWeek, newThisMonth, series, confirmed, blocked, providerRows, profileCompleted, newsletter, linked, subscribers] = await Promise.all([
      countOf(k(t)),
      countOf(k(t).where('created_at', '>=', new Date(now - 7 * DAY_MS))),
      countOf(k(t).where('created_at', '>=', new Date(now - 30 * DAY_MS))),
      dailyCounts(strapi, k(t), 'created_at'),
      count(uid, { confirmed: true }),
      count(uid, { blocked: true }),
      k(t).select('provider').count({ n: '*' }).groupBy('provider'),
      count(uid, { profileCompletedAt: { $notNull: true } }),
      count(uid, { newsletter: true }),
      identities(),
      newsletterSubscribers(),
    ]);
    return {
      total,
      newThisWeek,
      newThisMonth,
      series,
      confirmed,
      unconfirmed: total - confirmed,
      blocked,
      providers: providerRows
        .map((r: { provider: string | null; n: unknown }) => ({ provider: r.provider || 'local', users: Number(r.n) || 0 }))
        .sort((a: ProviderCount, b: ProviderCount) => b.users - a.users),
      identities: linked,
      profileCompleted,
      newsletter,
      subscribers,
      listUrl: listUrl(uid),
    };
  }

  /**
   * Images of the media library without usable alternative text: none, empty,
   * the file's own name, or a file name ("IMG_2041.jpg", the client shows
   * those as decorative too: apps/client/src/lib/utils/alt-text.ts).
   */
  function imagesWithoutAlt() {
    const uid = 'plugin::upload.file';
    const k = knex();
    const t = table(uid);
    const alt = column(uid, 'alternativeText');
    const name = column(uid, 'name');
    return k(t)
      .where(column(uid, 'mime'), 'like', 'image/%')
      .andWhere((q: Knex) => {
        q.whereNull(alt)
          .orWhereRaw(`TRIM(??) = ''`, [alt])
          .orWhereRaw('LOWER(TRIM(??)) = LOWER(TRIM(??))', [alt, name])
          .orWhere((file: Knex) => {
            file.whereRaw(`?? NOT LIKE '% %'`, [alt]).andWhere((ext: Knex) => {
              for (const e of IMAGE_EXTENSIONS) ext.orWhereRaw('LOWER(??) LIKE ?', [alt, `%.${e}`]);
            });
          });
      });
  }

  /** Of those, the ones attached to an entry or a component (files_related_mph). */
  function inUse(query: Knex) {
    const uid = 'plugin::upload.file';
    const t = table(uid);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const joinTable = (strapi.db.metadata.get(uid).attributes.related as any)?.joinTable;
    const morph: string = joinTable?.name ?? 'files_related_mph';
    const fileColumn: string = joinTable?.joinColumn?.name ?? 'file_id';
    return query.whereExists((sub: Knex) => {
      sub.select(knex().raw('1')).from(morph).whereRaw('??.?? = ??.??', [morph, fileColumn, t, 'id']);
    });
  }

  async function media(): Promise<MediaStats> {
    const uid = 'plugin::upload.file';
    const k = knex();
    const t = table(uid);
    const KIND = `CASE
        WHEN mime LIKE 'image/%' THEN 'image'
        WHEN mime LIKE 'video/%' THEN 'video'
        WHEN mime LIKE 'audio/%' THEN 'audio'
        ELSE 'document'
      END`;
    const [kindRows, largestRows, imagesMissingAlt] = await Promise.all([
      k(t).select(k.raw(`${KIND} AS kind`)).count({ n: '*' }).sum({ size: 'size' }).groupBy(k.raw(KIND)),
      k(t).select('document_id', 'name', 'mime', 'size', 'url').orderBy('size', 'desc').limit(3),
      countOf(imagesWithoutAlt()),
    ]);
    // Strapi stores sizes in kB.
    const bytes = (kb: unknown) => Math.round((Number(kb) || 0) * 1000);
    const byKind: Record<MediaKind, { count: number; bytes: number }> = {
      image: { count: 0, bytes: 0 },
      video: { count: 0, bytes: 0 },
      audio: { count: 0, bytes: 0 },
      document: { count: 0, bytes: 0 },
    };
    for (const row of kindRows) {
      const kind = row.kind as MediaKind;
      byKind[kind] = { count: Number(row.n) || 0, bytes: bytes(row.size) };
    }
    const kinds = Object.values(byKind);
    return {
      files: kinds.reduce((a, b) => a + b.count, 0),
      totalBytes: kinds.reduce((a, b) => a + b.bytes, 0),
      byKind,
      largest: largestRows.map((r: Record<string, unknown>) => ({
        documentId: r.document_id as string,
        name: String(r.name ?? ''),
        mime: String(r.mime ?? ''),
        bytes: bytes(r.size),
        url: String(r.url ?? ''),
      })),
      imagesMissingAlt,
      images: byKind.image.count,
      libraryUrl: '/plugins/upload',
    };
  }

  /** Path patterns of the site (config `siteRoutes`): exact, `/prefix/*`, or `:article`, `:event`, `:page` slugs. */
  async function brokenNavigation(): Promise<{ checked: number; broken: BrokenNavItem[] }> {
    const items = await strapi.db.query(NAVIGATION_ITEM).findMany({
      where: { type: 'INTERNAL' },
      select: ['id', 'title', 'path'],
      populate: { related: true, master: { select: ['name', 'locale'] } },
    });
    const routes: string[] = strapi.plugin('dashboard-stats').config('siteRoutes') ?? DEFAULT_SITE_ROUTES;
    const slugTypes: Record<string, string> = { article: UID.article, event: UID.event, page: UID.page };

    const normalize = (path: string) => {
      const clean = (path || '/').split(/[?#]/)[0].replace(/\/+$/, '');
      return clean.startsWith('/') ? clean || '/' : `/${clean}`;
    };
    const candidates = new Map<string, Set<string>>();
    const match = (path: string): Array<{ type: string; slug: string }> | true | false => {
      const segments = path.split('/').filter(Boolean);
      const needs: Array<{ type: string; slug: string }> = [];
      for (const route of routes) {
        if (route.endsWith('/*') && (path === route.slice(0, -2) || path.startsWith(route.slice(0, -1)))) return true;
        const parts = route.split('/').filter(Boolean);
        if (parts.length !== segments.length) continue;
        let ok = true;
        let need: { type: string; slug: string } | null = null;
        parts.forEach((part, i) => {
          if (part.startsWith(':') && slugTypes[part.slice(1)]) need = { type: part.slice(1), slug: decodeURIComponent(segments[i]) };
          else if (part !== segments[i]) ok = false;
        });
        if (!ok) continue;
        if (!need) return true;
        needs.push(need);
      }
      return needs.length ? needs : false;
    };

    const pending: Array<{ item: Record<string, any>; needs: Array<{ type: string; slug: string }> }> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
    const broken: BrokenNavItem[] = [];
    const describe = (item: Record<string, any>) => ({ navigation: item.master?.name ?? '', title: item.title ?? '', path: item.path ?? '' }); // eslint-disable-line @typescript-eslint/no-explicit-any
    for (const item of items) {
      // Linked to an entry: valid while the entry exists.
      if (Array.isArray(item.related) && item.related.length) continue;
      const result = match(normalize(item.path));
      if (result === true) continue;
      if (result === false) {
        broken.push(describe(item));
        continue;
      }
      for (const need of result) {
        if (!candidates.has(need.type)) candidates.set(need.type, new Set());
        candidates.get(need.type)!.add(need.slug);
      }
      pending.push({ item, needs: result });
    }
    // One query per content type for every slug the menus point at.
    const existing = new Map<string, Set<string>>();
    await Promise.all(
      [...candidates].map(async ([type, slugs]) => {
        const uid = slugTypes[type];
        if (!strapi.contentTypes[uid]) return existing.set(type, new Set());
        const rows = await knex()(table(uid)).distinct('slug').whereIn('slug', [...slugs]);
        existing.set(type, new Set(rows.map((r: { slug: string }) => r.slug)));
      }),
    );
    for (const { item, needs } of pending) {
      if (!needs.some((need) => existing.get(need.type)?.has(need.slug))) broken.push(describe(item));
    }
    return { checked: items.length, broken };
  }

  async function altText(): Promise<NonNullable<HealthStats['altText']>> {
    const uid = 'plugin::upload.file';
    const [images, missing, used] = await Promise.all([
      countOf(knex()(table(uid)).where(column(uid, 'mime'), 'like', 'image/%')),
      countOf(imagesWithoutAlt()),
      countOf(inUse(imagesWithoutAlt())),
    ]);
    return { images, missing, inUse: used, url: '/plugins/upload' };
  }

  async function health({ types = [], navigation, media: mediaAccess }: Scope): Promise<HealthStats> {
    const k = knex();
    const attributes = (uid: string) => model(uid).attributes ?? {};
    const empty = (field: string) => [{ [field]: { $null: true } }, { [field]: '' }];

    const seoTypes = types.filter((uid) => attributes(uid).metadata?.type === 'component');
    const coverTypes = types.filter((uid) => attributes(uid).coverImage?.type === 'media');
    const allLocales = await locales();
    const localizedTypes = allLocales.length > 1 ? types.filter(isLocalized) : [];

    const [seo, withoutCover, singleLocale, nav, alt] = await Promise.all([
      Promise.all(
        seoTypes.map(async (uid) => {
          const [entries, missingMeta, missingShareImage] = await Promise.all([
            count(uid, latestWhere(uid)),
            count(uid, latestWhere(uid, {
              $or: [{ metadata: { id: { $null: true } } }, { metadata: { $or: [...empty('metaTitle'), ...empty('metaDescription')] } }],
            })),
            count(uid, latestWhere(uid, { $or: [{ metadata: { id: { $null: true } } }, { metadata: { shareImage: { id: { $null: true } } } }] })),
          ]);
          return { uid, label: label(uid), entries, missingMeta, missingShareImage, listUrl: listUrl(uid) };
        }),
      ),
      Promise.all(
        coverTypes.map(async (uid) => ({
          uid,
          label: label(uid),
          count: await count(uid, latestWhere(uid, { coverImage: { id: { $null: true } } })),
          listUrl: listUrl(uid),
        })),
      ),
      Promise.all(
        localizedTypes.map(async (uid) => {
          const perDocument = latest(uid).select('document_id').groupBy('document_id');
          const [single, documents] = await Promise.all([
            countOf(k.from(perDocument.clone().havingRaw('COUNT(DISTINCT locale) = 1').as('single'))),
            countOf(k.from(perDocument.clone().as('docs'))),
          ]);
          return { uid, label: label(uid), count: single, documents, listUrl: listUrl(uid) };
        }),
      ),
      navigation && strapi.contentTypes[NAVIGATION_ITEM] ? brokenNavigation() : null,
      mediaAccess ? altText() : null,
    ]);

    const issues =
      seo.reduce((a, s) => a + s.missingMeta + s.missingShareImage, 0) +
      withoutCover.reduce((a, c) => a + c.count, 0) +
      singleLocale.reduce((a, s) => a + s.count, 0) +
      (nav?.broken.length ?? 0) +
      (alt?.missing ?? 0);

    return {
      seo,
      withoutCover,
      singleLocale: allLocales.length > 1 ? { locales: allLocales.length, types: singleLocale } : null,
      navigation: nav ? { ...nav, url: '/plugins/navigation' } : null,
      altText: alt,
      issues,
    };
  }

  async function databaseLabel(): Promise<string> {
    const name = client(strapi);
    const k = knex();
    try {
      if (name === 'sqlite') {
        const [row] = await k.raw('select sqlite_version() as v');
        return `SQLite ${row.v}`;
      }
      if (name === 'mysql') {
        const [[row]] = await k.raw('select version() as v');
        return `MySQL ${row.v}`;
      }
      const result = await k.raw('show server_version');
      return `PostgreSQL ${result.rows[0].server_version}`;
    } catch {
      return name;
    }
  }

  async function system({ tokens }: Scope): Promise<SystemStats> {
    const features: SystemStats['features'] = [
      { key: 'auth', label: 'End-user sign-in', enabled: AUTH_FEATURES.enabled },
      { key: 'password', label: 'Email & password', enabled: AUTH_FEATURES.password },
      { key: 'magicLink', label: 'Magic link', enabled: AUTH_FEATURES.magicLink },
      { key: 'phoneOtp', label: 'Phone OTP', enabled: AUTH_FEATURES.phoneOtp },
      {
        key: 'oauth',
        label: 'OAuth',
        enabled: AUTH_FEATURES.oauth.length > 0,
        ...(AUTH_FEATURES.oauth.length > 0 && { detail: AUTH_FEATURES.oauth.join(', ') }),
      },
      { key: 'emailConfirmation', label: 'Email confirmation', enabled: AUTH_FEATURES.emailConfirmation },
      { key: 'accessControl', label: 'Access control', enabled: AUTH_FEATURES.accessControl },
      { key: 'sso', label: 'Admin SSO', enabled: Boolean(strapi.plugin('oidc-sso')) },
      { key: 'sentry', label: 'Error reporting', enabled: Boolean(strapi.plugin('sentry')) && Boolean(strapi.config.get('plugin::sentry.dsn')) },
    ];

    let apiTokens: SystemStats['apiTokens'] = null;
    if (tokens) {
      const now = new Date();
      const soon = new Date(now.getTime() + 30 * DAY_MS);
      const tokenQuery = strapi.db.query('admin::api-token');
      // Names, types and expiry only: never the keys.
      const select = ['name', 'type', 'expiresAt'];
      const [total, expiringSoon, expired] = await Promise.all([
        tokenQuery.count(),
        tokenQuery.findMany({ select, where: { expiresAt: { $gte: now, $lte: soon } }, orderBy: { expiresAt: 'asc' }, limit: 10 }),
        tokenQuery.findMany({ select, where: { expiresAt: { $lt: now } }, orderBy: { expiresAt: 'desc' }, limit: 10 }),
      ]);
      const info = (t: { name: string; type: string; expiresAt: unknown }) => ({ name: t.name, type: t.type, expiresAt: iso(t.expiresAt) ?? '' });
      apiTokens = { total, expiringSoon: expiringSoon.map(info), expired: expired.map(info), url: '/settings/api-tokens' };
    }

    return {
      strapiVersion: strapi.config.get('info.strapi') ?? '',
      nodeVersion: process.version,
      environment: strapi.config.environment ?? process.env.NODE_ENV ?? 'development',
      appVersion: process.env.APP_VERSION || null,
      database: await databaseLabel(),
      uptimeSeconds: Math.round(process.uptime()),
      providers: {
        upload: strapi.config.get('plugin::upload.provider') ?? 'local',
        email: strapi.config.get('plugin::email.provider') ?? 'sendmail',
      },
      features,
      apiTokens,
    };
  }

  return { content, activity, events, inbox, users, media, health, system, windowStart };
};
