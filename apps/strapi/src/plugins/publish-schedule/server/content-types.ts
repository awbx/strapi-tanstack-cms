// Internal content type: hidden from the content manager and the content-type
// builder. A plain object (not schema.json) so tsc compiles it with the plugin.

/**
 * One scheduled publish or unpublish of one entry in one locale. Rows are
 * kept after they run (done / failed / cancelled) as the history the edit
 * view shows. `documentId` and `locale` are reserved attribute names in
 * Strapi 5, hence `entryDocumentId` and `entryLocale`.
 */
const schedule = {
  schema: {
    kind: 'collectionType',
    collectionName: 'publish_schedules',
    info: {
      singularName: 'schedule',
      pluralName: 'schedules',
      displayName: 'Publish schedule',
    },
    options: { draftAndPublish: false },
    pluginOptions: {
      'content-manager': { visible: false },
      'content-type-builder': { visible: false },
      i18n: { localized: false },
    },
    attributes: {
      /** Content type uid, e.g. `api::article.article`. */
      contentType: { type: 'string', required: true },
      entryDocumentId: { type: 'string', required: true },
      /** Null for a content type without i18n. */
      entryLocale: { type: 'string' },
      action: { type: 'enumeration', enum: ['publish', 'unpublish'], required: true },
      /** When to run (UTC). */
      at: { type: 'datetime', required: true },
      /** Not `status`: reserved in Strapi 5 (draft/published). The admin routes answer it as `status`. */
      runStatus: { type: 'enumeration', enum: ['pending', 'running', 'done', 'failed', 'cancelled'], default: 'pending', required: true },
      /** Why it failed (validation errors included). */
      error: { type: 'text' },
      /** Runs started: a process that died mid-job leaves `running`, picked up again once. */
      attempts: { type: 'integer', default: 0 },
      claimedAt: { type: 'datetime' },
      /** host:pid:random of the process that claimed it. */
      claimedBy: { type: 'string' },
      finishedAt: { type: 'datetime' },
      /** Admin user who scheduled it (name, kept if the user is deleted). */
      scheduledBy: { type: 'string' },
      scheduledById: { type: 'integer' },
    },
  },
};

export default { schedule };
