// Internal content type: hidden from the Content Manager and the content-type
// builder, and without Content API routes, so nobody edits a row. Rows are
// written by the plugin only (server/recorder.ts) and read through its admin
// routes. A plain object (not schema.json) so tsc compiles it with the plugin.

/**
 * One action by one actor on one entry. `documentId`, `entryId` and
 * `locale` are reserved attribute names in Strapi 5, hence `entryRef` (a
 * document id, or the numeric id of a media file, admin user or role) and
 * `entryLocale`. The admin routes still answer `entryId`.
 * No values are stored: only field names, so the log holds no personal data
 * beyond who the admin was.
 */
const log = {
  schema: {
    kind: 'collectionType',
    collectionName: 'audit_logs',
    info: {
      singularName: 'log',
      pluralName: 'logs',
      displayName: 'Audit log',
    },
    options: { draftAndPublish: false },
    pluginOptions: {
      'content-manager': { visible: false },
      'content-type-builder': { visible: false },
      i18n: { localized: false },
    },
    // The list sorts on it and the retention purge filters on it.
    indexes: [{ name: 'audit_logs_at_idx', columns: ['at'] }],
    attributes: {
      /** When it happened (UTC). */
      at: { type: 'datetime', required: true },
      action: { type: 'string', required: true },
      actorType: { type: 'enumeration', enum: ['admin', 'api-token', 'user', 'public', 'system'], required: true },
      /** Admin user id, API token id or site user id. */
      actorId: { type: 'string' },
      /** The admin's name and email, or "api token <name>", "system". Kept if the user is deleted. */
      actorLabel: { type: 'string' },
      /** Content type uid, or `admin::user` / `admin::role` for account events. */
      contentType: { type: 'string' },
      entryRef: { type: 'string' },
      /** `*`: every locale. Null for a content type without i18n. */
      entryLocale: { type: 'string' },
      /** The entry's title when it was logged (Content Manager main field). */
      label: { type: 'string' },
      /** Updates: names of the fields that changed. */
      changedFields: { type: 'json' },
      ip: { type: 'string' },
    },
  },
};

export default { log };
