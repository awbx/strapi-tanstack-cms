// import type { Core } from '@strapi/strapi';
import { bootstrap } from './bootstrap';
import { registerE2ERoutes } from './e2e';
import { guardDrafts } from './utils/preview';

export default {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  register({ strapi }: { strapi: any }) {
    // Drafts through the Content API only with an API token (preview).
    guardDrafts(strapi);
    // Contact messages are read in the admin only: no GraphQL queries or mutations either.
    strapi.plugin('graphql')?.service('extension').shadowCRUD('api::contact-message.contact-message').disable();
  },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async bootstrap({ strapi }: { strapi: any }) {
    // Only with E2E_ROUTES=true outside production (apps/e2e).
    registerE2ERoutes(strapi);
    await bootstrap();
  },
};
