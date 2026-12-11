/**
 * The form builder's content types. Plugin types (`plugin::forms.*`), not
 * `api::` ones, so the feature switch removes them with the plugin, the
 * sync-tool and the site's generated content types do not see them, and
 * nothing reaches the Content API or GraphQL except the plugin's own routes.
 * All hidden from the Content Manager and the Content-Type Builder: forms
 * and submissions are managed in the plugin's page (and its admin routes).
 *
 * - form: one per form, the editable definition (`definition`) and the
 *   settings; `version` is the published version (0: never published).
 * - form-version: immutable snapshot of a published definition. Submissions
 *   point to the version they were validated against.
 * - form-submission: the answers (JSON), the submitter, its status
 *   (`submissionStatus`), language, notes,
 *   assignee and a search text (plain column, searched with `$containsi`:
 *   the same query on Postgres and SQLite).
 * - form-file: a private uploaded file (metadata; bytes in the storage).
 * - webhook-delivery: one webhook call to make or made (the retry queue and
 *   the delivery log).
 * - form-start: started fills per form and day (the completion rate).
 * - form-throttle: one row per action allowed once in a while (a
 *   confirmation email per address and hour), claimed with a unique key:
 *   the same answer on every replica.
 * - form-schedule: a publish, close or reopen planned for a time (the
 *   publish one carries the snapshot reviewed when it was scheduled), run by
 *   the every-minute job (services/schedules.ts), claimed with a conditional
 *   update so one replica runs it.
 *
 * No attribute is named `status`, `locale`, `publishedAt` or `documentId`:
 * Strapi 5 reserves them (saving such an entry fails with "Invalid status").
 */
import { DELIVERY_UID, DUPLICATE_MODES, FILE_UID, FORM_STATUSES, FORM_UID, SCHEDULE_ACTIONS, SCHEDULE_STATES, SCHEDULE_UID, START_UID, SUBMISSION_STATUSES, SUBMISSION_UID, THROTTLE_UID, VERSION_UID } from '../shared/constants';

const hidden = {
  'content-manager': { visible: false },
  'content-type-builder': { visible: false },
};

const form = {
  schema: {
    kind: 'collectionType',
    collectionName: 'forms_forms',
    info: { singularName: 'form', pluralName: 'forms', displayName: 'Form' },
    options: { draftAndPublish: false },
    pluginOptions: hidden,
    attributes: {
      slug: { type: 'string', required: true, unique: true, maxLength: 100 },
      /** Internal name in the admin (the visitor sees the definition's texts). */
      name: { type: 'string', required: true, maxLength: 200 },
      /** `{ en, fr }`: the page title and the description of the standalone page. */
      title: { type: 'json' },
      description: { type: 'json' },
      /** Not `status`: Strapi 5 reserves it (draft/published) on every content type. */
      formStatus: { type: 'enumeration', enum: [...FORM_STATUSES], default: 'draft', required: true },
      access: { type: 'enumeration', enum: ['public', 'signed-in', 'unlisted'], default: 'public', required: true },
      /** The secret of an unlisted form's link. */
      accessToken: { type: 'string', private: true, maxLength: 100 },
      opensAt: { type: 'datetime' },
      closesAt: { type: 'datetime' },
      /** Accepted (non-spam) submissions at most; null: no limit. */
      maxSubmissions: { type: 'integer', min: 1 },
      /** Accepted submissions so far (kept by an atomic conditional update: the capacity check). */
      submissionCount: { type: 'integer', default: 0, required: true },
      closedMessage: { type: 'json' },
      /** `{ type: 'message' | 'redirect' | 'another', message, url, anotherLabel }`, texts translatable. */
      success: { type: 'json' },
      /** `{ staff: [{ to, toField, toMap, when }], confirmation: { enabled, emailField, subject, body, includeAnswers, includeFreeText } }`. */
      notifications: { type: 'json' },
      /** `[{ id, url, secret, enabled }]`: secrets never leave the admin routes. */
      webhooks: { type: 'json', private: true },
      duplicates: { type: 'enumeration', enum: [...DUPLICATE_MODES], default: 'none', required: true },
      /** The email field duplicates are counted on (`duplicates: email`). */
      duplicateField: { type: 'string', maxLength: 200 },
      /** Admin role ids that may see the form and its submissions; empty: every role with the permission. */
      allowedRoles: { type: 'json' },
      /** Days submissions are kept; null: FORMS_RETENTION_DAYS; 0: forever. */
      retentionDays: { type: 'integer', min: 0 },
      /** The definition being edited (@cms/forms FormDefinition). */
      definition: { type: 'json', required: true },
      /** The published version (0: never published). */
      version: { type: 'integer', default: 0, required: true },
      /** Set when the draft definition differs from the published version. */
      hasChanges: { type: 'boolean', default: false },
      lastPublishedAt: { type: 'datetime' },
    },
  },
};

const formVersion = {
  schema: {
    kind: 'collectionType',
    collectionName: 'forms_versions',
    info: { singularName: 'form-version', pluralName: 'form-versions', displayName: 'Form version' },
    options: { draftAndPublish: false },
    pluginOptions: hidden,
    attributes: {
      form: { type: 'relation', relation: 'manyToOne', target: FORM_UID },
      version: { type: 'integer', required: true },
      definition: { type: 'json', required: true },
      /** "Ada Admin (ada@example.com)", who published it. */
      publishedBy: { type: 'string', maxLength: 255 },
    },
  },
};

const submission = {
  schema: {
    kind: 'collectionType',
    collectionName: 'forms_submissions',
    info: { singularName: 'form-submission', pluralName: 'form-submissions', displayName: 'Form submission' },
    options: { draftAndPublish: false },
    pluginOptions: hidden,
    attributes: {
      form: { type: 'relation', relation: 'manyToOne', target: FORM_UID },
      version: { type: 'integer', required: true },
      answers: { type: 'json', required: true },
      /** Every answer as text, lower-cased: the admin's search. */
      searchText: { type: 'text' },
      /** Not `status` (reserved by Strapi 5). */
      submissionStatus: { type: 'enumeration', enum: [...SUBMISSION_STATUSES], default: 'new', required: true },
      spamReason: { type: 'string', maxLength: 40 },
      /** The locale the visitor filled the form in. Not `locale` (reserved by Strapi's i18n). */
      language: { type: 'string', maxLength: 20 },
      /** The page the form was on (path). */
      sourcePage: { type: 'string', maxLength: 300 },
      /** The signed-in site user who submitted, if any. */
      user: { type: 'relation', relation: 'manyToOne', target: 'plugin::users-permissions.user' },
      /** The submitter's email (lower-cased), from the first email field: duplicates, confirmation, GDPR requests. */
      email: { type: 'string', maxLength: 254 },
      /** Keyed hash of the IP (never the address). */
      ipHash: { type: 'string', maxLength: 64 },
      userAgent: { type: 'string', maxLength: 300 },
      /** `[{ at, author, text }]`: staff notes. */
      notes: { type: 'json' },
      assignee: { type: 'relation', relation: 'manyToOne', target: 'admin::user' },
      /** `{ staff: 'sent' | 'failed' | 'none', confirmation: ... }`: what the notification step did. */
      notified: { type: 'json' },
      /**
       * Duplicate control (`duplicates: user | email`): `<mode>:<form id>:<user id or email hash>`,
       * unique in the database so two requests at once cannot both get in.
       * Null for spam and forms without the control.
       */
      dedupeKey: { type: 'string', maxLength: 120, column: { unique: true } },
    },
  },
};

const file = {
  schema: {
    kind: 'collectionType',
    collectionName: 'forms_files',
    info: { singularName: 'form-file', pluralName: 'form-files', displayName: 'Form file' },
    options: { draftAndPublish: false },
    pluginOptions: hidden,
    attributes: {
      /** What the visitor puts in the answers (32 random characters). Unguessable, but not a read key. */
      ref: { type: 'string', required: true, unique: true, maxLength: 32 },
      form: { type: 'relation', relation: 'manyToOne', target: FORM_UID },
      /** Null until a submission uses it; still null after 2 h: purged. */
      submission: { type: 'relation', relation: 'manyToOne', target: SUBMISSION_UID },
      /** The file field's path (`cv`, `attendees.photo`). */
      field: { type: 'string', required: true, maxLength: 200 },
      name: { type: 'string', required: true, maxLength: 255 },
      /** Sniffed from the content. */
      mime: { type: 'string', required: true, maxLength: 100 },
      size: { type: 'integer', required: true },
      sha256: { type: 'string', maxLength: 64 },
      /** Where the bytes are (provider key). */
      storageKey: { type: 'string', required: true, maxLength: 255 },
      ipHash: { type: 'string', maxLength: 64 },
      /** When a submission took it (null: unused, purged after `orphanHours`; upload quotas count these). */
      attachedAt: { type: 'datetime' },
    },
  },
};

const delivery = {
  schema: {
    kind: 'collectionType',
    collectionName: 'forms_webhook_deliveries',
    info: { singularName: 'webhook-delivery', pluralName: 'webhook-deliveries', displayName: 'Form webhook delivery' },
    options: { draftAndPublish: false },
    pluginOptions: hidden,
    attributes: {
      form: { type: 'relation', relation: 'manyToOne', target: FORM_UID },
      submission: { type: 'relation', relation: 'manyToOne', target: SUBMISSION_UID },
      webhookId: { type: 'string', required: true, maxLength: 100 },
      url: { type: 'string', required: true, maxLength: 2000 },
      event: { type: 'string', required: true, maxLength: 60 },
      payload: { type: 'json', required: true },
      /** Not `status` (reserved by Strapi 5). */
      deliveryStatus: { type: 'enumeration', enum: ['pending', 'delivered', 'failed'], default: 'pending', required: true },
      attempts: { type: 'integer', default: 0, required: true },
      nextAt: { type: 'datetime' },
      /** HTTP status of the last attempt (0: no answer). */
      lastStatus: { type: 'integer' },
      lastError: { type: 'string', maxLength: 500 },
      deliveredAt: { type: 'datetime' },
      claimedAt: { type: 'datetime' },
    },
  },
};

const start = {
  schema: {
    kind: 'collectionType',
    collectionName: 'forms_starts',
    info: { singularName: 'form-start', pluralName: 'form-starts', displayName: 'Form starts' },
    options: { draftAndPublish: false },
    pluginOptions: hidden,
    attributes: {
      /** The form's id (a plain column, not a relation: counted with one atomic UPDATE). */
      formId: { type: 'integer', required: true },
      /** YYYY-MM-DD (UTC). */
      day: { type: 'string', required: true, maxLength: 10 },
      count: { type: 'integer', default: 0, required: true },
    },
  },
};

const throttle = {
  schema: {
    kind: 'collectionType',
    collectionName: 'forms_throttles',
    info: { singularName: 'form-throttle', pluralName: 'form-throttles', displayName: 'Form throttle' },
    options: { draftAndPublish: false },
    pluginOptions: hidden,
    attributes: {
      /** What is limited, hashed (`confirm:<form id>:<address hash>`). Unique: one claim at a time. */
      throttleKey: { type: 'string', required: true, maxLength: 120, column: { unique: true } },
      /** The claim stops counting then (and is purged). */
      expiresAt: { type: 'datetime', required: true },
    },
  },
};

const schedule = {
  schema: {
    kind: 'collectionType',
    collectionName: 'forms_schedules',
    info: { singularName: 'form-schedule', pluralName: 'form-schedules', displayName: 'Form schedule' },
    options: { draftAndPublish: false },
    pluginOptions: hidden,
    attributes: {
      form: { type: 'relation', relation: 'manyToOne', target: FORM_UID },
      action: { type: 'enumeration', enum: [...SCHEDULE_ACTIONS], required: true },
      /** When it was asked to run (UTC). */
      publishAt: { type: 'datetime', required: true },
      /** `publish`: the draft definition when it was scheduled (what goes live). */
      definition: { type: 'json' },
      /** sha256 of the snapshot (keys sorted): `draftChangedSince` compares the draft with it. */
      snapshotHash: { type: 'string', maxLength: 64 },
      /** The admin user who scheduled it (not `createdBy`: Strapi reserves it). Name kept if the user is deleted. */
      scheduledById: { type: 'integer' },
      scheduledByName: { type: 'string', maxLength: 255 },
      /** Not `status` (reserved by Strapi 5). */
      scheduleState: { type: 'enumeration', enum: [...SCHEDULE_STATES], default: 'pending', required: true },
      /** Runs started (a failed run is tried again later, up to the limit). */
      attempts: { type: 'integer', default: 0, required: true },
      lastError: { type: 'text' },
      /** When it may run next: `publishAt`, later after a failed attempt (backoff). */
      runAt: { type: 'datetime', required: true },
      claimedAt: { type: 'datetime' },
      /** host:pid:random of the process that claimed it. */
      claimedBy: { type: 'string', maxLength: 120 },
      finishedAt: { type: 'datetime' },
    },
  },
};

export default {
  form,
  'form-schedule': schedule,
  'form-version': formVersion,
  'form-submission': submission,
  'form-file': file,
  'webhook-delivery': delivery,
  'form-start': start,
  'form-throttle': throttle,
};

export const PRIVATE_TYPES = [VERSION_UID, SUBMISSION_UID, FILE_UID, DELIVERY_UID, START_UID, THROTTLE_UID, SCHEDULE_UID];
