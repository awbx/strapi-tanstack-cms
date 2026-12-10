// import type { Core } from '@strapi/strapi';
import { bootstrap } from './bootstrap';
import { registerE2ERoutes } from './e2e';
import { bootstrapSearch, destroySearch } from './search/sync';
import { guardDrafts } from './utils/preview';
import { describeRelatedArticlesField, limitRelatedArticles } from './utils/related-articles';

export default {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  register({ strapi }: { strapi: any }) {
    // Drafts through the Content API only with an API token (preview).
    guardDrafts(strapi);
    // At most three related articles picked by hand per article and language.
    limitRelatedArticles(strapi);
    // Contact messages are read in the admin only: no GraphQL queries or mutations either.
    strapi.plugin('graphql')?.service('extension').shadowCRUD('api::contact-message.contact-message').disable();
  },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async bootstrap({ strapi }: { strapi: any }) {
    // Only with E2E_ROUTES=true outside production (apps/e2e).
    registerE2ERoutes(strapi);
    await describeRelatedArticlesField(strapi);
    await bootstrap();
    // Site search (FEATURES.search): after the seed, so a fresh site is indexed once.
    await bootstrapSearch(strapi);
  },
  destroy() {
    destroySearch();
  },
};
