/**
 * Shared sections (README "Shared sections"): a `shared-section` document
 * holds sections; the `sections.shared-section` component places it in a
 * page's dynamic zone, and the site renders its sections there. Edited once,
 * changed on every page that uses it.
 *
 * - No recursion: a shared section cannot hold `sections.shared-section`
 *   (its dynamic zone does not list it, and the Document Service middleware
 *   below refuses it, which the schema alone does not do for code writes).
 * - Locale and status follow the page: the French page shows the French
 *   version of the shared section, the published page its published version,
 *   a draft (preview) its draft. Strapi links a relation within one locale:
 *   a page can only place a shared section that has a version in its own
 *   locale. Without a published version, the published page shows nothing
 *   there.
 * - Publishing a shared section changes every page that references it:
 *   the client's caches are purged (revalidate.ts, with the references in its
 *   reason), and the referencing pages are re-indexed for site search.
 * - Strapi drops a published page's link to a shared section that is
 *   unpublished (or was a draft when the page was published). When the shared
 *   section is published again, those links are restored here, so
 *   unpublishing a CTA for a while does not empty it from every page.
 * - "Used on N pages": GET /admin/shared-sections/:documentId/usage, shown
 *   in the edit view (src/admin/extensions/shared-section-usage.tsx).
 */
import { errors } from '@strapi/utils';

import { SEARCH_POPULATE } from '../search/document';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

export const SHARED_SECTION_UID = 'api::shared-section.shared-section';
export const SHARED_SECTION_COMPONENT = 'sections.shared-section';

/** A document (one locale) that places a shared section. */
export interface SharedSectionReference {
  uid: string;
  documentId: string;
  locale: string | null;
}

/** Whether `data` (a shared section as written) places a shared section in its own sections. */
export function containsSharedSection(data: unknown): boolean {
  const sections = (data as { sections?: unknown } | null | undefined)?.sections;
  return Array.isArray(sections) && sections.some((section) => (section as { __component?: unknown } | null)?.__component === SHARED_SECTION_COMPONENT);
}

/** The schema of `uid` places no shared section in itself (boot check: the Content-Type Builder could add it). */
export function assertNoRecursion(strapi: Strapi) {
  const attributes = strapi.contentType(SHARED_SECTION_UID)?.attributes ?? {};
  for (const [name, attr] of Object.entries(attributes) as Array<[string, { type: string; components?: string[] }]>) {
    if (attr.type === 'dynamiczone' && attr.components?.includes(SHARED_SECTION_COMPONENT)) {
      throw new Error(`${SHARED_SECTION_UID}.${name} must not list ${SHARED_SECTION_COMPONENT}: a shared section cannot hold another one`);
    }
  }
}

interface DynamicZoneOwner {
  uid: string;
  field: string;
  table: string;
  entityColumn: string;
  componentColumn: string;
  typeColumn: string;
  orderColumn: string;
}

/** Every dynamic zone that accepts `sections.shared-section`, with its join table. */
function owners(strapi: Strapi): DynamicZoneOwner[] {
  const out: DynamicZoneOwner[] = [];
  for (const [uid, model] of Object.entries(strapi.contentTypes) as Array<[string, { attributes: Record<string, { type: string; components?: string[] }> }]>) {
    for (const [field, attr] of Object.entries(model.attributes)) {
      if (attr.type !== 'dynamiczone' || !attr.components?.includes(SHARED_SECTION_COMPONENT)) continue;
      const joinTable = strapi.db.metadata.get(uid)?.attributes?.[field]?.joinTable;
      if (!joinTable) continue;
      out.push({
        uid,
        field,
        table: joinTable.name,
        entityColumn: joinTable.joinColumn.name,
        componentColumn: joinTable.morphColumn.idColumn.name,
        typeColumn: joinTable.morphColumn.typeColumn.name,
        orderColumn: Object.keys(joinTable.orderBy ?? { order: 'asc' })[0] ?? 'order',
      });
    }
  }
  return out;
}

/** The component -> shared section link table. */
function linkTable(strapi: Strapi) {
  const joinTable = strapi.db.metadata.get(SHARED_SECTION_COMPONENT).attributes.sharedSection.joinTable;
  return { table: joinTable.name as string, component: joinTable.joinColumn.name as string, target: joinTable.inverseJoinColumn.name as string };
}

const unique = <T>(items: T[], key: (item: T) => string) => [...new Map(items.map((item) => [key(item), item])).values()];

/** Runs `work` with a knex bound to the current transaction (or a new one). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function withKnex<T>(strapi: Strapi, work: (knex: (table: string) => any) => Promise<T>): Promise<T> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return strapi.db.transaction(({ trx }: any) => work((table: string) => strapi.db.getConnection(table).transacting(trx)));
}

/**
 * The documents (each locale) whose dynamic zone places the shared section
 * `documentId`, found through its draft versions (always there, and always
 * linked: Strapi only drops published links). `locale` narrows to one.
 */
export async function findReferences(strapi: Strapi, documentId: string, locale?: string): Promise<SharedSectionReference[]> {
  const rows: Array<{ id: number }> = await strapi.db
    .query(SHARED_SECTION_UID)
    .findMany({ where: { documentId, ...(locale ? { locale } : {}) }, select: ['id'] });
  if (rows.length === 0) return [];
  const link = linkTable(strapi);
  return withKnex(strapi, async (knex) => {
    const components: number[] = (await knex(link.table).whereIn(link.target, rows.map((row) => row.id)).select(link.component)).map(
      (row: Record<string, number>) => row[link.component],
    );
    if (components.length === 0) return [];
    const out: SharedSectionReference[] = [];
    for (const owner of owners(strapi)) {
      const entityIds: number[] = (
        await knex(owner.table)
          .whereIn(owner.componentColumn, components)
          .where(owner.typeColumn, SHARED_SECTION_COMPONENT)
          .where('field', owner.field)
          .select(owner.entityColumn)
      ).map((row: Record<string, number>) => row[owner.entityColumn]);
      if (entityIds.length === 0) continue;
      const entities: Array<{ documentId: string; locale?: string | null }> = await strapi.db
        .query(owner.uid)
        .findMany({ where: { id: { $in: [...new Set(entityIds)] } }, select: ['documentId', 'locale'] });
      out.push(...entities.map((entity) => ({ uid: owner.uid, documentId: entity.documentId, locale: entity.locale ?? null })));
    }
    return unique(out, (ref) => `${ref.uid}:${ref.documentId}:${ref.locale}`);
  });
}

/**
 * After the shared section `documentId` is published: the published pages
 * whose link to it Strapi dropped (it was unpublished, or a draft when the
 * page was published) get it back. A published page's shared-section
 * components are matched with its draft's by position; a link is only added
 * where the published one is empty and the draft's points to this shared
 * section, in the same locale. Returns the number of links restored.
 */
export async function restorePublishedLinks(strapi: Strapi, documentId: string): Promise<number> {
  const versions: Array<{ id: number; locale: string | null; publishedAt: string | null }> = await strapi.db
    .query(SHARED_SECTION_UID)
    .findMany({ where: { documentId }, select: ['id', 'locale', 'publishedAt'] });
  const drafts = new Map(versions.filter((v) => !v.publishedAt).map((v) => [v.id, v.locale]));
  const published = new Map(versions.filter((v) => v.publishedAt).map((v) => [v.locale, v.id]));
  if (drafts.size === 0 || published.size === 0) return 0;
  const link = linkTable(strapi);

  return withKnex(strapi, async (knex) => {
    let restored = 0;
    const targetOf = async (componentIds: number[]) => {
      const rows = componentIds.length ? await knex(link.table).whereIn(link.component, componentIds).select(link.component, link.target) : [];
      return new Map<number, number>(rows.map((row: Record<string, number>) => [row[link.component], row[link.target]]));
    };
    for (const owner of owners(strapi)) {
      const sharedComponentsOf = async (entityId: number): Promise<number[]> =>
        (
          await knex(owner.table)
            .where(owner.entityColumn, entityId)
            .where(owner.typeColumn, SHARED_SECTION_COMPONENT)
            .where('field', owner.field)
            .orderBy(owner.orderColumn, 'asc')
            .select(owner.componentColumn)
        ).map((row: Record<string, number>) => row[owner.componentColumn]);

      const linkedComponents: number[] = (await knex(link.table).whereIn(link.target, [...drafts.keys()]).select(link.component)).map(
        (row: Record<string, number>) => row[link.component],
      );
      if (linkedComponents.length === 0) continue;
      const draftEntityIds: number[] = (
        await knex(owner.table)
          .whereIn(owner.componentColumn, linkedComponents)
          .where(owner.typeColumn, SHARED_SECTION_COMPONENT)
          .where('field', owner.field)
          .distinct(owner.entityColumn)
      ).map((row: Record<string, number>) => row[owner.entityColumn]);

      for (const draftEntityId of draftEntityIds) {
        const draft = await strapi.db.query(owner.uid).findOne({ where: { id: draftEntityId }, select: ['documentId', 'locale', 'publishedAt'] });
        if (!draft || draft.publishedAt) continue;
        const live = await strapi.db
          .query(owner.uid)
          .findOne({ where: { documentId: draft.documentId, ...(draft.locale ? { locale: draft.locale } : {}), publishedAt: { $notNull: true } }, select: ['id'] });
        if (!live) continue;
        const draftComponents = await sharedComponentsOf(draftEntityId);
        const liveComponents = await sharedComponentsOf(live.id);
        if (draftComponents.length !== liveComponents.length) continue;
        const draftTargets = await targetOf(draftComponents);
        const liveTargets = await targetOf(liveComponents);
        for (let i = 0; i < draftComponents.length; i++) {
          const draftTarget = draftTargets.get(draftComponents[i]!);
          if (draftTarget === undefined || !drafts.has(draftTarget) || liveTargets.has(liveComponents[i]!)) continue;
          const target = published.get(drafts.get(draftTarget) ?? null);
          if (target === undefined) continue;
          await knex(link.table).insert({ [link.component]: liveComponents[i], [link.target]: target });
          restored++;
        }
      }
    }
    return restored;
  });
}

/** Re-indexes the published versions of `references` for site search (when the Meilisearch plugin is on). */
export async function reindexReferences(strapi: Strapi, references: SharedSectionReference[]) {
  const plugin = strapi.plugin('meilisearch');
  if (!plugin || references.length === 0) return;
  const searchTypes: Record<string, keyof typeof SEARCH_POPULATE> = { 'api::page.page': 'page', 'api::article.article': 'article', 'api::event.event': 'event' };
  for (const ref of references) {
    const type = searchTypes[ref.uid];
    if (!type) continue;
    try {
      const entry = await strapi.documents(ref.uid).findOne({
        documentId: ref.documentId,
        ...(ref.locale ? { locale: ref.locale } : {}),
        status: 'published',
        populate: SEARCH_POPULATE[type],
      });
      if (!entry) continue;
      await plugin.service('meilisearch').updateEntriesInMeilisearch({ contentType: ref.uid, entries: [entry] });
    } catch (error) {
      strapi.log.warn(`[shared-sections] re-indexing ${ref.uid} ${ref.documentId} (${ref.locale}) failed: ${(error as Error).message}`);
    }
  }
}

const CHANGES_PAGES = new Set(['publish', 'unpublish', 'delete']);

/** For registerRevalidation (revalidate.ts): a shared section's purge lists the documents that place it. */
export const sharedSectionReferences =
  (strapi: Strapi) =>
  (uid: string, documentId: string): Promise<SharedSectionReference[] | undefined> =>
    uid === SHARED_SECTION_UID ? findReferences(strapi, documentId) : Promise.resolve(undefined);

/** register(): the recursion guard, and what publishing a shared section does to the pages that use it. */
export function registerSharedSections(strapi: Strapi) {
  assertNoRecursion(strapi);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  strapi.documents.use(async (context: any, next: () => Promise<unknown>) => {
    if (context.uid !== SHARED_SECTION_UID) return next();
    if (['create', 'update'].includes(context.action) && containsSharedSection(context.params?.data)) {
      throw new errors.ValidationError('A shared section cannot contain another shared section.');
    }
    if (!CHANGES_PAGES.has(context.action)) return next();

    const documentId: string | undefined = context.params?.documentId;
    // Before the action: a delete takes the links with it.
    const before = documentId ? await findReferences(strapi, documentId) : [];
    const result = await next();
    if (!documentId) return result;
    try {
      if (context.action === 'publish') {
        const restored = await restorePublishedLinks(strapi, documentId);
        if (restored) strapi.log.info(`[shared-sections] ${restored} published page link(s) to shared section ${documentId} restored`);
      }
      await reindexReferences(strapi, before);
    } catch (error) {
      strapi.log.warn(`[shared-sections] after ${context.action} of ${documentId}: ${(error as Error).message}`);
    }
    return result;
  });
}

/** A page's title for the usage list. */
function labelOf(entry: Record<string, unknown> | null | undefined): string {
  const metadata = entry?.metadata as { metaTitle?: unknown } | undefined;
  for (const value of [entry?.shortName, metadata?.metaTitle, entry?.title, entry?.slug]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return entry?.slug === '' ? 'Home' : String(entry?.documentId ?? '');
}

/** GET /admin/shared-sections/:documentId/usage?locale=: the pages that place it, for its edit view. */
export function registerSharedSectionAdminRoutes(strapi: Strapi) {
  strapi.server.routes({
    type: 'admin',
    prefix: '/admin',
    routes: [
      {
        method: 'GET',
        path: '/shared-sections/:documentId/usage',
        config: { policies: ['admin::isAuthenticatedAdmin'] },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        handler: async (ctx: any) => {
          const ability = ctx.state.userAbility;
          if (!ability?.can('plugin::content-manager.explorer.read', SHARED_SECTION_UID)) {
            ctx.status = 403;
            ctx.body = { data: null, error: { status: 403, name: 'ForbiddenError', message: 'Forbidden', details: {} } };
            return;
          }
          const locale = typeof ctx.query?.locale === 'string' && ctx.query.locale ? ctx.query.locale : undefined;
          const references = await findReferences(strapi, ctx.params.documentId, locale);
          const data = [];
          for (const ref of references) {
            const canRead = ability.can('plugin::content-manager.explorer.read', ref.uid);
            const entry = canRead
              ? await strapi.db.query(ref.uid).findOne({ where: { documentId: ref.documentId, ...(ref.locale ? { locale: ref.locale } : {}), publishedAt: null }, populate: { metadata: true } })
              : null;
            data.push({ ...ref, title: canRead ? labelOf(entry) : null });
          }
          ctx.body = { data };
        },
      },
    ],
  });
}
