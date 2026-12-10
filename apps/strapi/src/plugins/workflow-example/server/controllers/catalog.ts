/**
 * Content API: reference data for the request form. Sites come with their
 * locations in one populated query (the nested site → locations relation).
 */
import { EQUIPMENT_UID, SITE_UID } from '../content-types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;

export default ({ strapi }: { strapi: Row }) => ({
  /** GET /sites -> { data: Site[] } with `locations` */
  async sites(ctx: Ctx) {
    const sites = await strapi.documents(SITE_UID).findMany({
      fields: ['documentId', 'name', 'address'],
      sort: ['name:asc'],
      populate: { locations: { fields: ['documentId', 'name', 'kind', 'capacity'], sort: ['name:asc'] } },
    });
    ctx.body = {
      data: sites.map((site: Row) => ({
        documentId: site.documentId,
        name: site.name,
        address: site.address ?? null,
        locations: (site.locations ?? []).map((l: Row) => ({
          documentId: l.documentId,
          name: l.name,
          kind: l.kind,
          capacity: l.capacity ?? null,
        })),
      })),
    };
  },

  /** GET /equipment -> { data: Equipment[] } */
  async equipment(ctx: Ctx) {
    const rows = await strapi.documents(EQUIPMENT_UID).findMany({ fields: ['documentId', 'name', 'sku', 'stock'], sort: ['name:asc'] });
    ctx.body = { data: rows.map((e: Row) => ({ documentId: e.documentId, name: e.name, sku: e.sku, stock: e.stock ?? 0 })) };
  },

  /** GET /tags -> { data: Tag[] }: the site's categories (default locale). */
  async tags(ctx: Ctx) {
    const rows = await strapi.documents('api::category.category').findMany({ fields: ['documentId', 'name', 'slug'], sort: ['name:asc'] });
    ctx.body = { data: rows.map((t: Row) => ({ documentId: t.documentId, name: t.name, slug: t.slug ?? null })) };
  },
});
