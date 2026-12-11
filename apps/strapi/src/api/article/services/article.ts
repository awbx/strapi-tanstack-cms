import { factories } from '@strapi/strapi';

const UID = 'api::article.article';

/** What a card shows (the articles list's fields): cover, category, the byline and the tags included. */
export const CARD_FIELDS = ['title', 'slug', 'excerpt', 'readingTime', 'publishedAt', 'locale'];
// What the site's <Image> reads: the size (no layout shift), the type and
// version (AVIF/WebP variants), the copies and the editor's focal point.
const IMAGE = { fields: ['url', 'alternativeText', 'width', 'height', 'mime', 'formats', 'focalPoint', 'updatedAt'] };
export const CARD_POPULATE = {
  coverImage: IMAGE,
  category: { fields: ['name', 'slug'] },
  authors: { fields: ['name', 'slug'], populate: { avatar: IMAGE } },
  tags: { fields: ['name', 'slug'] },
};
const NEWEST_FIRST = ['publishedAt:desc', 'id:desc'];

interface Card {
  documentId: string;
  [key: string]: unknown;
}

export default factories.createCoreService(UID, ({ strapi }) => ({
  /**
   * The articles to read after the published article `slug` in `locale`, at
   * most `limit`, or null when it has no published version in that locale.
   * Published versions in `locale` only, never the article itself, no
   * duplicates, filled in this order:
   *
   * 1. the editor's picks (`relatedArticles`), in their order;
   * 2. the articles that share a tag with it, newest first;
   * 3. the same category's, newest first;
   * 4. the newest articles.
   *
   * At most four queries, each limited to the places still free: the article
   * with its picks, then one per automatic step that is still needed.
   */
  async related(slug: string, { locale, limit }: { locale: string; limit: number }): Promise<Card[] | null> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const documents = strapi.documents(UID) as any;
    const article = (await documents.findFirst({
      locale,
      status: 'published',
      filters: { slug: { $eq: slug } },
      fields: ['slug'],
      populate: {
        category: { fields: ['slug'] },
        tags: { fields: ['slug'] },
        // A published version links to published articles only; the filter
        // keeps it that way whatever the relation's history.
        relatedArticles: { fields: CARD_FIELDS, populate: CARD_POPULATE, filters: { publishedAt: { $notNull: true } } },
      },
    })) as (Card & { category?: Card | null; tags?: Card[]; relatedArticles?: Card[] }) | null;
    if (!article) return null;

    const picked: Card[] = [];
    const seen = new Set([article.documentId]);
    const take = (cards: Card[]) => {
      for (const card of cards) {
        if (picked.length >= limit) return;
        if (seen.has(card.documentId)) continue;
        seen.add(card.documentId);
        picked.push(card);
      }
    };
    const newest = (filters: Record<string, unknown>): Promise<Card[]> =>
      documents.findMany({
        locale,
        status: 'published',
        filters: { ...filters, documentId: { $notIn: [...seen] } },
        fields: CARD_FIELDS,
        populate: CARD_POPULATE,
        sort: NEWEST_FIRST,
        limit: limit - picked.length,
      });

    take(article.relatedArticles ?? []);
    const tags = (article.tags ?? []).map((tag) => tag.documentId);
    if (picked.length < limit && tags.length) {
      take(await newest({ tags: { documentId: { $in: tags } } }));
    }
    if (picked.length < limit && article.category) {
      take(await newest({ category: { documentId: { $eq: article.category.documentId } } }));
    }
    if (picked.length < limit) take(await newest({}));
    return picked;
  },
}));
