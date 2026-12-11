/**
 * The form builder (README "Forms", packages/forms/SPEC.md). Loaded when
 * FORMS_FEATURES.enabled (@cms/shared; config/plugins.ts), and always in
 * integration tests and `pnpm cms-types` (config/env/test/plugins.ts).
 *
 * - Content types: ./content-types.ts (plugin types, private, no GraphQL).
 * - Public routes `/api/forms/*`, admin routes `/forms/*`: ./routes.ts.
 * - Cron (`server.cron.enabled`): webhook deliveries every minute; daily
 *   retention and purge of unused uploads.
 * - Personal data: the `privacy` service is a source of the app's privacy
 *   requests (src/api/privacy).
 * - Example forms seeded once (unless SKIP_SEED): ./seed.ts.
 */
import { ACTIONS, PLUGIN_ID } from '../shared/constants';
import { formsConfig, type FormsConfig } from './config';
import contentTypes, { PRIVATE_TYPES } from './content-types';
import admin from './controllers/admin';
import publicController from './controllers/public';
import routes from './routes';
import { seedExampleForms } from './seed';
import files from './services/files';
import forms from './services/forms';
import inbox from './services/inbox';
import maintenance from './services/maintenance';
import notifications from './services/notifications';
import options from './services/options';
import privacy from './services/privacy';
import stats from './services/stats';
import submissions from './services/submissions';
import webhooks from './services/webhooks';
import { FORM_UID } from '../shared/constants';
import type { Ctx, Strapi } from './utils';

const actionUid = (action: string) => action.replace(`plugin::${PLUGIN_ID}.`, '');

export default {
  register({ strapi }: { strapi: Strapi }) {
    // Only the plugin's routes expose forms: no GraphQL queries or mutations.
    const graphql = strapi.plugin('graphql')?.service('extension');
    for (const uid of [FORM_UID, ...PRIVATE_TYPES]) graphql?.shadowCRUD(uid).disable();
  },

  async bootstrap({ strapi }: { strapi: Strapi }) {
    await strapi.service('admin::permission').actionProvider.registerMany([
      { section: 'plugins', displayName: 'Manage forms', uid: actionUid(ACTIONS.manage), pluginName: PLUGIN_ID, subCategory: 'Forms' },
      { section: 'plugins', displayName: 'Read submissions', uid: actionUid(ACTIONS.read), pluginName: PLUGIN_ID, subCategory: 'Submissions' },
      { section: 'plugins', displayName: 'Update submissions', uid: actionUid(ACTIONS.update), pluginName: PLUGIN_ID, subCategory: 'Submissions' },
      { section: 'plugins', displayName: 'Export submissions', uid: actionUid(ACTIONS.export), pluginName: PLUGIN_ID, subCategory: 'Submissions' },
      { section: 'plugins', displayName: 'Delete submissions', uid: actionUid(ACTIONS.delete), pluginName: PLUGIN_ID, subCategory: 'Submissions' },
    ]);

    const service = (name: string) => strapi.plugin(PLUGIN_ID).service(name);
    const guard = (name: string, task: () => Promise<unknown>) => async () => {
      try {
        await task();
      } catch (error) {
        strapi.log.error(`[forms] ${name} failed: ${(error as Error).message}`);
      }
    };
    // Registered whatever the setting; Strapi starts them only with `server.cron.enabled`.
    strapi.cron.add({
      formsWebhooks: { task: guard('webhook queue', () => service('webhooks').run()), options: { rule: '30 * * * * *' } },
      formsMaintenance: {
        task: guard('daily purge', async () => {
          await service('maintenance').purgeExpired();
          await service('maintenance').purgeOrphans();
        }),
        options: { rule: '0 50 3 * * *' },
      },
    });

    const storage = (strapi.config.get(`plugin::${PLUGIN_ID}`) as FormsConfig).storage;
    strapi.log.info(`[forms] files are stored ${storage.kind === 's3' ? `in the bucket ${storage.bucket}` : `in ${storage.dir}`}`);
    if (storage.kind === 'local' && process.env.NODE_ENV === 'production' && !process.env.FORMS_FILES_DIR) {
      strapi.log.warn('[forms] uploads are on the container\'s own disk: set S3_BUCKET_FORM_FILES (a private bucket) or FORMS_FILES_DIR (a volume) to keep them');
    }

    if (!['1', 'true'].includes(process.env.SKIP_SEED ?? '')) {
      try {
        await seedExampleForms(strapi);
      } catch (error) {
        strapi.log.error(`[forms] example forms not seeded: ${(error as Error).message}`);
      }
    }
  },

  config: {
    default: () => formsConfig(process.env),
    validator(config: FormsConfig) {
      if (!config?.storage || !['local', 's3'].includes(config.storage.kind)) throw new Error('[forms] storage must be local or s3');
      if (!(config.maxFileBytes > 0)) throw new Error('[forms] maxFileBytes must be positive');
    },
  },

  contentTypes,
  controllers: { admin, public: publicController },
  services: { forms, submissions, files, options, notifications, webhooks, stats, inbox, privacy, maintenance },
  policies: {
    /** Any of `config.actions` (Strapi's admin::hasPermissions wants them all). */
    has(ctx: Ctx, config: { actions: string[] }) {
      const ability = ctx.state.userAbility;
      return Boolean(ability && config.actions.some((action) => ability.can(action)));
    },
  },
  routes,
};
