/**
 * Scheduled publish and unpublish, per entry and per locale.
 *
 * - Editors set "Publish at" / "Unpublish at" in the edit view's side panel
 *   (admin/src). The admin routes below check the Content Manager's publish
 *   permission.
 * - Strapi cron (`server.cron.enabled`, config/server.ts) runs `tick` every
 *   minute on each replica; a conditional UPDATE lets only one of them run a
 *   given job (server/scheduler.ts). A tick also runs at boot, so schedules
 *   missed while Strapi was down run then.
 * - Publishing goes through the Document Service, so middlewares, lifecycles
 *   and webhooks behave as with the Publish button.
 */
import contentTypes from './content-types';
import scheduler from './scheduler';
import schedules from './schedules';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

const service = (strapi: Strapi, name: 'scheduler' | 'schedules') => strapi.plugin('publish-schedule').service(name);

const controller = ({ strapi }: { strapi: Strapi }) => ({
  async entry(ctx: Ctx) {
    ctx.body = { data: await service(strapi, 'schedules').forEntry(ctx.state.userAbility, ctx.query) };
  },
  async upcoming(ctx: Ctx) {
    const days = Math.min(Math.max(Number(ctx.query.days) || 7, 1), 90);
    ctx.body = { data: await service(strapi, 'schedules').upcoming(ctx.state.userAbility, days, ctx.state.user) };
  },
  async create(ctx: Ctx) {
    ctx.body = { data: await service(strapi, 'schedules').create(ctx.state.userAbility, ctx.state.user, ctx.request.body?.data ?? ctx.request.body) };
  },
  async cancel(ctx: Ctx) {
    ctx.body = { data: await service(strapi, 'schedules').cancel(ctx.state.userAbility, ctx.params.id) };
  },
});

const authenticated = { policies: ['admin::isAuthenticatedAdmin'] };

export default {
  register({ strapi }: { strapi: Strapi }) {
    // A deleted entry (or locale) cancels its pending schedules.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    strapi.documents.use(async (context: any, next: () => Promise<unknown>) => {
      const result = await next();
      if (context.action === 'delete' && strapi.contentTypes[context.uid]?.options?.draftAndPublish && context.uid.startsWith('api::')) {
        await service(strapi, 'schedules').cancelForDeleted(context.uid, context.params?.documentId);
      }
      return result;
    });
  },

  bootstrap({ strapi }: { strapi: Strapi }) {
    const { rule } = strapi.config.get('plugin::publish-schedule') as { rule: string };
    const tick = async () => {
      try {
        await service(strapi, 'scheduler').tick();
      } catch (error) {
        strapi.log.error(`[publish-schedule] tick failed: ${(error as Error).message}`);
      }
    };
    // Registered whatever the setting; Strapi only starts cron jobs when
    // `server.cron.enabled` is true.
    strapi.cron.add({ publishSchedule: { task: tick, options: { rule } } });
    if (strapi.config.get('server.cron.enabled')) {
      // Catch up on what was missed while Strapi was down, once it is up.
      setTimeout(tick, 5_000).unref();
    } else {
      strapi.log.warn('[publish-schedule] server.cron.enabled is false: scheduled publishing will not run on this process.');
    }
  },

  config: {
    default: {
      /** Cron rule of the tick (every minute). */
      rule: '* * * * *',
      /** Due jobs one tick runs. The rest wait for the next minute. */
      batchSize: 25,
      /** A job `running` longer than this was left by a process that died. */
      staleAfterMs: 10 * 60 * 1000,
      /** Runs started before a job left behind that way is marked failed. */
      maxAttempts: 2,
    },
    validator(config: { rule?: unknown; batchSize?: unknown; staleAfterMs?: unknown; maxAttempts?: unknown }) {
      if (typeof config.rule !== 'string') throw new Error('publish-schedule: rule must be a cron rule');
      for (const key of ['batchSize', 'staleAfterMs', 'maxAttempts'] as const) {
        if (typeof config[key] !== 'number' || (config[key] as number) < 1) throw new Error(`publish-schedule: ${key} must be a positive number`);
      }
    },
  },
  contentTypes,
  controllers: { schedules: controller },
  services: { scheduler, schedules },
  routes: {
    admin: {
      type: 'admin',
      routes: [
        { method: 'GET', path: '/entry', handler: 'schedules.entry', config: authenticated },
        { method: 'GET', path: '/upcoming', handler: 'schedules.upcoming', config: authenticated },
        { method: 'POST', path: '/schedules', handler: 'schedules.create', config: authenticated },
        { method: 'DELETE', path: '/schedules/:id', handler: 'schedules.cancel', config: authenticated },
      ],
    },
  },
};
