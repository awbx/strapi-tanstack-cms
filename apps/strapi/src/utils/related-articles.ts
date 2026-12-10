/**
 * The editor's related articles (`relatedArticles` on an article): at most
 * three per article and language, and a hint under the field in the admin.
 *
 * The relation is localized like every relation of a localized type in
 * Strapi 5: each language version has its own picks, linked to the versions
 * of the picked articles in that same language. Draft and published versions
 * each have theirs too; the site reads the published ones.
 */
import { errors } from '@strapi/utils';
import { RELATED_ARTICLES, RELATED_ARTICLES_HINT } from '@cms/strapi-schemas/articles';

const UID = 'api::article.article';
const FIELD = 'relatedArticles';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

export function tooManyRelatedMessage(count: number): string {
  return `An article can have at most ${RELATED_ARTICLES.maxCurated} related articles (this one has ${count}). Remove ${count - RELATED_ARTICLES.maxCurated}: the rest is filled automatically.`;
}

/** The most related articles any version of the document has in `locale` (draft or published). */
async function curatedCount(strapi: Strapi, documentId: string, locale: string | undefined): Promise<number> {
  const versions = (await strapi.db.query(UID).findMany({
    where: { documentId, ...(locale ? { locale } : {}) },
    select: ['id'],
    populate: { [FIELD]: { select: ['id'] } },
  })) as Array<{ [FIELD]?: unknown[] }>;
  return Math.max(0, ...versions.map((version) => version[FIELD]?.length ?? 0));
}

/**
 * Document Service middleware: a create or update that touches the relation
 * runs in a transaction, and is undone with a ValidationError on the field
 * when the version it wrote ends up with more than three. Counting after the
 * write covers every shape the relation accepts (a list of ids, `set`,
 * `connect` / `disconnect` with positions) without re-implementing them.
 */
export function limitRelatedArticles(strapi: Strapi) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  strapi.documents.use(async (context: any, next: () => Promise<any>) => {
    if (context.uid !== UID || !['create', 'update'].includes(context.action)) return next();
    if (context.params?.data?.[FIELD] === undefined) return next();
    return strapi.db.transaction(async () => {
      const result = await next();
      const documentId = result?.documentId ?? context.params.documentId;
      const count = documentId ? await curatedCount(strapi, documentId, result?.locale ?? context.params.locale) : 0;
      if (count > RELATED_ARTICLES.maxCurated) {
        const message = tooManyRelatedMessage(count);
        throw new errors.ValidationError(message, { errors: [{ path: [FIELD], message, name: 'ValidationError' }] });
      }
      return result;
    });
  });
}

/**
 * The hint under the field in the Content Manager ("Up to 3; …"). Set when
 * the field has no description yet, so an admin's own wording is kept.
 */
export async function describeRelatedArticlesField(strapi: Strapi): Promise<void> {
  const contentTypes = strapi.plugin('content-manager')?.service('content-types');
  const contentType = contentTypes?.findContentType(UID);
  if (!contentType) return;
  const configuration = await contentTypes.findConfiguration(contentType);
  const edit = configuration?.metadatas?.[FIELD]?.edit;
  if (!edit || edit.description) return;
  await contentTypes.updateConfiguration(contentType, {
    metadatas: { ...configuration.metadatas, [FIELD]: { ...configuration.metadatas[FIELD], edit: { ...edit, description: RELATED_ARTICLES_HINT } } },
  });
}
