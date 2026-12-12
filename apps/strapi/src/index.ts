// import type { Core } from '@strapi/strapi';
import { bootstrap } from './bootstrap';
import { registerAdminRuntimeRoutes } from './utils/admin-runtime';
import { registerE2ERoutes } from './e2e';
import { bootstrapSearch, destroySearch } from './search/sync';
import { bootstrapNewsletter, registerNewsletterAdminRoutes } from './utils/newsletter/bootstrap';
import { guardDrafts } from './utils/preview';
import { assertProductionSecrets } from './utils/secrets';
import { registerPrivacyAdminRoutes, registerRetentionCron } from './utils/privacy-admin';
import { describeRelatedArticlesField, limitRelatedArticles } from './utils/related-articles';
import { describeRedirectFields, registerRedirects } from './utils/redirects';
import { registerRevalidation, startRevalidation, type Revalidator } from './utils/revalidate';
import { registerSharedSectionAdminRoutes, registerSharedSections, sharedSectionReferences } from './utils/shared-sections';

let revalidator: Revalidator | undefined;

export default {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  register({ strapi }: { strapi: any }) {
    // Production refuses placeholder or short APP_KEYS, JWT secrets, salts and encryption key (at start, not at build).
    assertProductionSecrets(process.env);
    // Drafts through the Content API only with an API token (preview).
    guardDrafts(strapi);
    // At most three related articles picked by hand per article and language.
    limitRelatedArticles(strapi);
    // Contact messages are read in the admin only: no GraphQL queries or mutations either.
    strapi.plugin('graphql')?.service('extension').shadowCRUD('api::contact-message.contact-message').disable();
    // Lead form submissions: posted to POST /api/lead-form-submissions only, read in the admin.
    strapi.plugin('graphql')?.service('extension').shadowCRUD('api::lead-form-submission.lead-form-submission').disable();
    // Newsletter subscribers too (the admin and its CSV export).
    strapi.plugin('graphql')?.service('extension').shadowCRUD('api::newsletter-subscriber.newsletter-subscriber').disable();
    // Redirects: checked on save (no loops or chains), added when a published slug changes; admin only.
    registerRedirects(strapi);
    strapi.plugin('graphql')?.service('extension').shadowCRUD('api::redirect.redirect').disable();
    // The client's page cache is purged when public content changes (CLIENT_REVALIDATE_URL).
    revalidator = registerRevalidation(strapi, undefined, { referencedBy: sharedSectionReferences(strapi) });
    // Shared sections: no recursion, and their pages follow a publish (after the purge middleware: runs inside it).
    registerSharedSections(strapi);
  },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async bootstrap({ strapi }: { strapi: any }) {
    // Only with E2E_ROUTES=true outside production (apps/e2e).
    registerE2ERoutes(strapi);
    // The admin's runtime config and its base path (src/utils/admin-runtime.ts).
    registerAdminRuntimeRoutes(strapi);
    registerNewsletterAdminRoutes(strapi);
    // Personal data requests by email (super admins) and the inbox retention cron.
    registerPrivacyAdminRoutes(strapi);
    registerRetentionCron(strapi);
    registerSharedSectionAdminRoutes(strapi);
    await describeRelatedArticlesField(strapi);
    await describeRedirectFields(strapi);
    await bootstrap();
    if (revalidator) await startRevalidation(strapi, revalidator);
    // Site search (FEATURES.search): after the seed, so a fresh site is indexed once.
    await bootstrapSearch(strapi);
    // Profile opt-ins to subscribers, the sync and purge cron (FEATURES.newsletter).
    await bootstrapNewsletter(strapi);
  },
  destroy() {
    destroySearch();
  },
};
