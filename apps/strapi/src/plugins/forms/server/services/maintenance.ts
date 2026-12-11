/**
 * Cleanup jobs (Strapi cron, `server.cron.enabled`; CRON_ENABLED=false stops
 * them): daily, submissions past their form's retention (or
 * FORMS_RETENTION_DAYS); every 15 minutes, uploads no submission used within
 * 2 hours. Every replica may run them: deleting twice is harmless.
 */
import { FORM_UID, SUBMISSION_UID } from '../../shared/constants';
import { getService, settings, type Strapi } from '../utils';

export default ({ strapi }: { strapi: Strapi }) => ({
  /** Deletes submissions older than the retention of their form; returns how many. */
  async purgeExpired(now = Date.now()) {
    const fallback = settings().retentionDays;
    const forms: Array<{ id: number; retentionDays: number | null }> = await strapi.db.query(FORM_UID).findMany({ select: ['id', 'retentionDays'] });
    let deleted = 0;
    for (const form of forms) {
      const days = form.retentionDays ?? fallback;
      if (!days) continue;
      const cutoff = new Date(now - days * 86_400_000);
      for (;;) {
        const rows = await strapi.db.query(SUBMISSION_UID).findMany({ where: { form: { id: form.id }, createdAt: { $lt: cutoff } }, select: ['id'], limit: 500 });
        if (!rows.length) break;
        deleted += await getService('inbox').deleteRows(form.id, rows.map((row: { id: number }) => row.id));
        if (rows.length < 500) break;
      }
    }
    if (deleted) strapi.log.info(`[forms] retention: ${deleted} submission(s) deleted`);
    return deleted;
  },

  async purgeOrphans(now = Date.now()) {
    return getService('files').purgeOrphans(now);
  },
});
