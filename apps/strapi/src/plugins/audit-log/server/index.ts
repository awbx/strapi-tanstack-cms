/**
 * Admin audit log: who created, changed, published or deleted what, and when.
 * Strapi's own Audit Logs are an Enterprise feature.
 *
 * - Recording: a Document Service middleware for the project's content types
 *   (server/documents.ts) and event hub listeners for media files, admin
 *   sign-ins, admin accounts and roles (server/events.ts). Rows hold field
 *   names, never values.
 * - Storage: `plugin::audit-log.log` (table `audit_logs`), hidden from the
 *   Content Manager, no Content API, no GraphQL: read-only.
 * - Retention: a daily Strapi cron job deletes rows older than
 *   AUDIT_LOG_RETENTION_DAYS (`server.cron.enabled`, CRON_ENABLED=false stops it).
 * - Reading: admin routes below, for super admins and roles with
 *   `plugin::audit-log.read` (Settings > Roles > Plugins > Audit log).
 */
import { READ_ACTION } from '../shared/types';
import contentTypes from './content-types';
import { registerDocumentAudit } from './documents';
import { registerEventAudit } from './events';
import logs from './logs';
import recorder, { type AuditConfig } from './recorder';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

const service = (strapi: Strapi) => strapi.plugin('audit-log').service('logs');

const controller = ({ strapi }: { strapi: Strapi }) => ({
  async list(ctx: Ctx) {
    ctx.body = await service(strapi).list(ctx.query);
  },
  async filters(ctx: Ctx) {
    ctx.body = { data: await service(strapi).filters() };
  },
  async exportCsv(ctx: Ctx) {
    const csv = await service(strapi).exportCsv(ctx.query);
    ctx.set('Content-Type', 'text/csv; charset=utf-8');
    ctx.set('Content-Disposition', `attachment; filename="audit-log-${new Date().toISOString().slice(0, 10)}.csv"`);
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = csv;
  },
});

const canRead = {
  policies: ['admin::isAuthenticatedAdmin', { name: 'admin::hasPermissions', config: { actions: [READ_ACTION] } }],
};

export default {
  register({ strapi }: { strapi: Strapi }) {
    registerDocumentAudit(strapi);
    // Not public content: no GraphQL queries either.
    strapi.plugin('graphql')?.service('extension').shadowCRUD('plugin::audit-log.log').disable();
  },

  async bootstrap({ strapi }: { strapi: Strapi }) {
    await strapi.service('admin::permission').actionProvider.registerMany([
      { section: 'plugins', displayName: 'Read the audit log', uid: 'read', pluginName: 'audit-log' },
    ]);
    registerEventAudit(strapi);

    const { purgeRule, enabled } = strapi.config.get('plugin::audit-log') as AuditConfig;
    if (!enabled) strapi.log.warn('[audit-log] SKIP_AUDIT is set: nothing is recorded on this process.');
    // Registered whatever the setting; Strapi only starts cron jobs when
    // `server.cron.enabled` is true. Every replica runs it: deleting old rows twice is harmless.
    strapi.cron.add({
      auditLogPurge: {
        task: async () => {
          try {
            await service(strapi).purge();
          } catch (error) {
            strapi.log.error(`[audit-log] purge failed: ${(error as Error).message}`);
          }
        },
        options: { rule: purgeRule },
      },
    });
  },

  async destroy({ strapi }: { strapi: Strapi }) {
    await strapi.plugin('audit-log').service('recorder').flush();
  },

  config: {
    default: {
      enabled: true,
      retentionDays: 180,
      /** Daily at 03:40 (server time). */
      purgeRule: '0 40 3 * * *',
      privateTypes: [
        'api::contact-message.contact-message',
        'api::lead-form-submission.lead-form-submission',
        'api::newsletter-subscriber.newsletter-subscriber',
        'api::consent-record.consent-record',
        'plugin::forms.form-submission',
        'plugin::forms.form-file',
      ],
      exclude: [],
    } satisfies AuditConfig,
    validator(config: Partial<AuditConfig>) {
      if (typeof config.enabled !== 'boolean') throw new Error('audit-log: enabled must be a boolean');
      if (typeof config.retentionDays !== 'number' || !Number.isFinite(config.retentionDays) || config.retentionDays < 0) {
        throw new Error('audit-log: retentionDays must be a number of days (0 keeps everything)');
      }
      if (typeof config.purgeRule !== 'string') throw new Error('audit-log: purgeRule must be a cron rule');
      for (const key of ['privateTypes', 'exclude'] as const) {
        if (!Array.isArray(config[key]) || config[key]!.some((uid) => typeof uid !== 'string')) throw new Error(`audit-log: ${key} must be content type uids`);
      }
    },
  },
  contentTypes,
  controllers: { logs: controller },
  services: { recorder, logs },
  routes: {
    admin: {
      type: 'admin',
      routes: [
        { method: 'GET', path: '/logs', handler: 'logs.list', config: canRead },
        { method: 'GET', path: '/logs/export.csv', handler: 'logs.exportCsv', config: canRead },
        { method: 'GET', path: '/filters', handler: 'logs.filters', config: canRead },
      ],
    },
  },
};
