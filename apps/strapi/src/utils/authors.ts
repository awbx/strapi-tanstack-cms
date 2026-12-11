/**
 * Article authors: `authors` (a relation to the Author collection) replaced
 * the free-text `author` string. The string is kept for one release, private
 * and hidden in the admin, so that a database from before the switch still
 * has its values when it boots; `migrateArticleAuthors` then moves them
 * (README "Tags and authors"). The next release removes the attribute.
 */

const ARTICLE = 'api::article.article';
const AUTHOR = 'api::author.author';
const LEGACY_FIELD = 'author';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

interface ArticleRow {
  id: number;
  locale: string | null;
  author: string | null;
  authors?: Array<{ id: number }>;
}

interface AuthorRow {
  id: number;
  documentId: string;
  locale: string | null;
  name: string;
  slug: string | null;
}

/** A URL slug from a name: `Zoë O'Brien` → `zoe-o-brien`. */
export function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'author';
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** An existing author with this name (any locale), or a new one in `locale`. */
async function findOrCreateAuthor(strapi: Strapi, name: string, locale: string): Promise<{ documentId: string; created: boolean }> {
  const candidates = (await strapi.db.query(AUTHOR).findMany({
    where: { name: { $eqi: name } },
    select: ['id', 'documentId', 'locale', 'name', 'slug'],
  })) as AuthorRow[];
  const existing = candidates.find((author) => sameName(author.name, name));
  if (existing) return { documentId: existing.documentId, created: false };

  // A free slug: `ada-lovelace`, else `ada-lovelace-2`, … (uid fields are unique per locale).
  const base = slugify(name);
  let slug = base;
  for (let n = 2; await strapi.db.query(AUTHOR).findOne({ where: { slug }, select: ['id'] }); n++) slug = `${base}-${n}`;
  const created = await strapi.documents(AUTHOR).create({ locale, data: { name: name.trim(), slug } });
  return { documentId: created.documentId, created: true };
}

/**
 * The author's version in `locale`, created from another version when it has
 * none: the shared fields (name, slug, avatar, social links) are copied, so
 * saving it does not blank them in the other languages.
 */
async function authorVersion(strapi: Strapi, documentId: string, locale: string): Promise<number> {
  const found = (await strapi.db.query(AUTHOR).findOne({ where: { documentId, locale }, select: ['id'] })) as { id: number } | null;
  if (found) return found.id;
  const source = (await strapi.db.query(AUTHOR).findOne({
    where: { documentId },
    populate: ['avatar', 'socialLinks'],
  })) as (AuthorRow & { avatar?: { id: number } | null; socialLinks?: Array<Record<string, unknown>> }) | null;
  await strapi.documents(AUTHOR).update({
    documentId,
    locale,
    data: {
      name: source?.name,
      slug: source?.slug,
      avatar: source?.avatar?.id ?? null,
      socialLinks: (source?.socialLinks ?? []).map(({ id: _id, ...link }) => link),
    },
  });
  const version = (await strapi.db.query(AUTHOR).findOne({ where: { documentId, locale }, select: ['id'] })) as { id: number };
  return version.id;
}

/**
 * Moves the legacy `author` strings to the `authors` relation, every article
 * row (each locale, draft and published): an Author per distinct name
 * (matched by name, case-insensitively, so an author an editor already
 * created is reused), its version in the article's locale, the link, then
 * the string is cleared. A row that already has authors keeps them; its
 * string is cleared too. Runs at every boot: rows without a string are not
 * read, so once done it is one query. Through Strapi's query engine on the
 * known model only (no information_schema lookup, which hosted Postgres
 * roles may not read).
 */
export async function migrateArticleAuthors(strapi: Strapi, log: (message: string) => void = () => {}): Promise<{ authors: number; articles: number }> {
  if (!strapi.contentType(ARTICLE)?.attributes?.[LEGACY_FIELD]) return { authors: 0, articles: 0 };
  const rows = (await strapi.db.query(ARTICLE).findMany({
    where: { [LEGACY_FIELD]: { $notNull: true } },
    select: ['id', 'locale', LEGACY_FIELD],
    populate: { authors: { select: ['id'] } },
  })) as ArticleRow[];
  if (rows.length === 0) return { authors: 0, articles: 0 };

  const defaultLocale: string = (await strapi.plugin('i18n')?.service('locales')?.getDefaultLocale?.()) ?? 'en';
  const byName = new Map<string, string>();
  let createdAuthors = 0;
  let linked = 0;
  for (const row of rows) {
    const name = row.author?.trim() ?? '';
    if (name && !row.authors?.length) {
      const key = name.toLowerCase();
      let documentId = byName.get(key);
      if (!documentId) {
        const author = await findOrCreateAuthor(strapi, name, row.locale ?? defaultLocale);
        if (author.created) createdAuthors++;
        documentId = author.documentId;
        byName.set(key, documentId);
      }
      const versionId = await authorVersion(strapi, documentId, row.locale ?? defaultLocale);
      await strapi.db.query(ARTICLE).update({ where: { id: row.id }, data: { authors: [versionId], [LEGACY_FIELD]: null } });
      linked++;
    } else {
      await strapi.db.query(ARTICLE).update({ where: { id: row.id }, data: { [LEGACY_FIELD]: null } });
    }
  }
  if (linked || createdAuthors) log(`${linked} article version(s) linked to their author (${createdAuthors} author(s) created from the old author field)`);
  return { authors: createdAuthors, articles: linked };
}

/**
 * The legacy field is hidden in the Content Manager's edit view (it is still
 * in the schema until the next release, see above).
 */
export async function hideLegacyAuthorField(strapi: Strapi): Promise<void> {
  const contentTypes = strapi.plugin('content-manager')?.service('content-types');
  const contentType = contentTypes?.findContentType(ARTICLE);
  if (!contentType) return;
  const configuration = await contentTypes.findConfiguration(contentType);
  const metadata = configuration?.metadatas?.[LEGACY_FIELD];
  if (!metadata?.edit || metadata.edit.visible === false) return;
  await contentTypes.updateConfiguration(contentType, {
    metadatas: {
      ...configuration.metadatas,
      [LEGACY_FIELD]: {
        ...metadata,
        edit: { ...metadata.edit, visible: false, editable: false, description: 'Deprecated: replaced by Authors. Moved there at boot; removed in the next release.' },
        list: { ...metadata.list, searchable: false, sortable: false },
      },
    },
  });
}
