import { factories } from '@strapi/strapi';
import { errors } from '@strapi/utils';
import { articleSlugSchema, relatedArticlesQuerySchema } from '@cms/strapi-schemas/articles';

const UID = 'api::article.article';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

export default factories.createCoreController(UID, ({ strapi }) => ({
  /**
   * GET /api/articles/:slug/related?locale=&limit=: see the service's
   * `related` for the order. 400 on a bad `limit`, 404 when the article has
   * no published version in the locale.
   */
  async related(ctx: Ctx) {
    const slug = articleSlugSchema.safeParse(ctx.params.slug);
    const query = relatedArticlesQuerySchema.safeParse({ locale: ctx.query.locale, limit: ctx.query.limit });
    if (!slug.success || !query.success) {
      const issues = [...(slug.error?.issues ?? []), ...(query.error?.issues ?? [])];
      throw new errors.ValidationError(issues[0]?.message ?? 'Invalid request', {
        errors: issues.map((issue) => ({ path: issue.path, message: issue.message, name: 'ValidationError' })),
      });
    }
    const locale: string = query.data.locale ?? (await strapi.plugin('i18n').service('locales').getDefaultLocale());
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const articles = await (strapi.service(UID) as any).related(slug.data, { locale, limit: query.data.limit });
    if (!articles) throw new errors.NotFoundError('Article not found');
    ctx.body = { data: await this.sanitizeOutput(articles, ctx) };
  },
}));
