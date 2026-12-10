/**
 * The newsletter's server wiring at boot (src/index.ts), when
 * FEATURES.newsletter is on:
 *
 * - the profile opt-ins from before subscribers existed become subscribers
 *   (once per address, idempotent);
 * - cron: the provider sync queue every minute, the purge of unconfirmed
 *   sign-ups daily (NEWSLETTER_CRON=false turns both off);
 * - the admin's CSV export, `GET /admin/newsletter-subscribers/export.csv` (admin
 *   API), for admins who may read subscribers in the Content Manager.
 */
import { NEWSLETTER_FEATURES } from '@cms/shared';

import type { NewsletterConfig } from './config';

const UID = 'api::newsletter-subscriber.newsletter-subscriber';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

export function registerNewsletterAdminRoutes(strapi: Strapi) {
  strapi.server.routes({
    type: 'admin',
    prefix: '/admin',
    routes: [
      {
        method: 'GET',
        path: '/newsletter-subscribers/export.csv',
        config: { policies: ['admin::isAuthenticatedAdmin'] },
        handler: async (ctx: Ctx) => {
          const ability = ctx.state.userAbility;
          if (!ability?.can('plugin::content-manager.explorer.read', UID)) {
            ctx.status = 403;
            ctx.body = { data: null, error: { status: 403, name: 'ForbiddenError', message: 'Forbidden', details: {} } };
            return;
          }
          const csv = await strapi.service(UID).exportCsv();
          const day = new Date().toISOString().slice(0, 10);
          ctx.set('Content-Type', 'text/csv; charset=utf-8');
          ctx.set('Content-Disposition', `attachment; filename="newsletter-subscribers-${day}.csv"`);
          ctx.set('Cache-Control', 'private, no-store');
          ctx.body = csv;
          strapi.log.info(`[newsletter] CSV export by admin ${ctx.state.user?.id ?? '?'}`);
        },
      },
    ],
  });
}

export async function bootstrapNewsletter(strapi: Strapi) {
  if (!NEWSLETTER_FEATURES.enabled) return;
  const service = strapi.service(UID);
  try {
    await service.migrateUserFlags();
  } catch (error) {
    strapi.log.error(`[newsletter] migrating profile opt-ins failed: ${(error as Error).message}`);
  }

  const settings = strapi.config.get('newsletter') as NewsletterConfig;
  if (!settings.cron) return;
  strapi.cron.add({
    newsletterSync: {
      task: async () => {
        await service.processQueue();
      },
      options: { rule: '0 * * * * *' },
    },
    newsletterPurge: {
      task: async () => {
        await service.purgePending();
      },
      options: { rule: '0 17 3 * * *' },
    },
  });
}
