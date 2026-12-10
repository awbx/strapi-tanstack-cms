/**
 * `GET /api/articles/:slug/related`: the articles to read next (curated, then
 * automatic; see the article service's `related`).
 *
 * Public like the other article reads: the seed grants
 * `api::article.article.related` to every end-user role next to find and
 * findOne (bootstrap's ensureContentPermissions). `request`/`response` are the
 * zod schemas of `@cms/strapi-schemas/articles`, so the route is in the
 * OpenAPI spec and `$api` types it (`pnpm cms-types`).
 */
import { articleSlugSchema, relatedArticlesQueryParams, relatedArticlesResponseSchema } from '@cms/strapi-schemas/articles';

export default {
  type: 'content-api',
  routes: [
    {
      method: 'GET',
      path: '/articles/:slug/related',
      handler: 'article.related',
      request: { params: { slug: articleSlugSchema }, query: relatedArticlesQueryParams },
      response: relatedArticlesResponseSchema,
    },
  ],
};
