/**
 * Routes for the end-to-end tests (apps/e2e), mounted only with
 * E2E_ROUTES=true outside production. Not part of the app: the project has no
 * content type guarded by `plugin::auth-extras.can` yet, so this gives the
 * role-gated test one route to call.
 *
 *   GET /api/e2e/review-queue   `can(leadSubmission, review)`: reviewers 200, members 403
 */
import { AUTH_FEATURES } from '@cms/shared';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

export function registerE2ERoutes(strapi: Strapi) {
  if (process.env.E2E_ROUTES !== 'true') return;
  if (process.env.NODE_ENV === 'production') {
    strapi.log.warn('[e2e] E2E_ROUTES is ignored when NODE_ENV=production');
    return;
  }
  if (!AUTH_FEATURES.accessControl) {
    strapi.log.warn('[e2e] E2E_ROUTES needs access control on (CMS_FEATURES_AUTH=1)');
    return;
  }
  strapi.server.routes({
    type: 'content-api',
    routes: [
      {
        method: 'GET',
        path: '/e2e/review-queue',
        config: {
          policies: [{ name: 'plugin::auth-extras.can', config: { resource: 'leadSubmission', action: 'review' } }],
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        handler: async (ctx: any) => {
          ctx.body = { data: [] };
        },
      },
    ],
  });
  strapi.log.info('[e2e] mounted GET /api/e2e/review-queue');
}
