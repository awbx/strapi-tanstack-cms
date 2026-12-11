/**
 * `collection` fields: options taken from the site's content. Only the
 * sources of this allow-list can be named by a form (`x-cms.source`), only
 * published entries are offered, only the label and the documentId leave
 * Strapi, and filters are equality on the listed fields.
 */
import type { CollectionSource } from '@cms/forms';

import type { Strapi } from '../utils';

interface OptionSource {
  uid: string;
  label: string;
  /** Filters a form may set: field → how it is matched. */
  filters: Record<string, (value: unknown) => Record<string, unknown> | null>;
  sort: Record<string, 'asc' | 'desc'>;
  /** Added to every query (e.g. events not over yet). */
  base?: () => Record<string, unknown>;
}

const scalar = (field: string) => (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? { [field]: { $eq: value } } : null;
const bySlug = (relation: string) => (value: unknown) => (typeof value === 'string' ? { [relation]: { slug: { $eq: value } } } : null);

export const OPTION_SOURCES: Record<string, OptionSource> = {
  events: {
    uid: 'api::event.event',
    label: 'title',
    filters: { category: bySlug('category'), eventStatus: scalar('eventStatus'), isFeatured: scalar('isFeatured') },
    sort: { startDate: 'asc' },
    // Upcoming and ongoing events: one that is over cannot be chosen.
    base: () => ({ $or: [{ endDate: { $gte: new Date().toISOString() } }, { endDate: { $null: true }, startDate: { $gte: new Date().toISOString() } }] }),
  },
  articles: { uid: 'api::article.article', label: 'title', filters: { category: bySlug('category') }, sort: { title: 'asc' } },
  categories: { uid: 'api::category.category', label: 'name', filters: {}, sort: { name: 'asc' } },
  pages: { uid: 'api::page.page', label: 'shortName', filters: {}, sort: { shortName: 'asc' } },
};

export const MAX_OPTIONS = 200;

export default ({ strapi }: { strapi: Strapi }) => {
  function filtersOf(source: OptionSource, wanted: CollectionSource['filters']) {
    const and: Record<string, unknown>[] = source.base ? [source.base()] : [];
    for (const [field, value] of Object.entries(wanted ?? {})) {
      const filter = source.filters[field]?.(value);
      if (filter) and.push(filter);
    }
    return and.length ? { $and: and } : {};
  }

  return {
    known: (collection: string) => Object.prototype.hasOwnProperty.call(OPTION_SOURCES, collection),

    /** Published entries of the source in the locale: `{ value: documentId, label }`. */
    async list(spec: CollectionSource, locale: string, search?: string) {
      const source = OPTION_SOURCES[spec.collection];
      if (!source || !strapi.contentType(source.uid)) return [];
      const filters = filtersOf(source, spec.filters);
      const query = search?.trim() ? { $and: [filters, { [source.label]: { $containsi: search.trim() } }] } : filters;
      const rows = await strapi.documents(source.uid).findMany({
        status: 'published',
        locale,
        filters: query,
        fields: [source.label],
        sort: source.sort,
        limit: MAX_OPTIONS,
      });
      return rows.map((row: Record<string, unknown>) => ({ value: String(row.documentId), label: String(row[source.label] ?? '') }));
    },

    /** Whether `documentId` is one of the source's options (any locale: the visitor may switch). */
    async has(spec: CollectionSource, documentId: string) {
      const source = OPTION_SOURCES[spec.collection];
      if (!source || !strapi.contentType(source.uid)) return false;
      // Any locale: the query engine (the Document Service reads one locale at a time).
      const found = await strapi.db.query(source.uid).findOne({
        select: ['id'],
        where: { $and: [filtersOf(source, spec.filters), { documentId: { $eq: documentId } }, { publishedAt: { $notNull: true } }] },
      });
      return Boolean(found);
    },
  };
};
