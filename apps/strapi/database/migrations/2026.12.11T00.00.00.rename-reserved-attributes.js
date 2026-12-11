'use strict';

/**
 * Strapi 5 reserves some attribute names (`status`, `locale`, `meta`,
 * `entryId`, ...): an attribute called `status` cannot be saved from the
 * admin ("Invalid status"). The attributes were renamed; this renames their
 * columns so existing databases keep their values.
 *
 * Strapi runs this once per database (table `strapi_migrations`), before the
 * schema sync: without it the sync would drop the old column and add an
 * empty new one.
 *
 * No information_schema / hasColumn (the hosted Postgres role cannot read
 * the catalog): each rename is tried in its own savepoint and "no such table",
 * "no such column" and "already exists" count as done. So a fresh database
 * (no tables yet), a column renamed already, or a plugin that is off are all
 * no-ops.
 */
const RENAMES = [
  // api::newsletter-subscriber.newsletter-subscriber
  ['newsletter_subscribers', 'status', 'subscription_status'],
  ['newsletter_subscribers', 'locale', 'preferred_locale'],
  // api::contact-message.contact-message
  ['contact_messages', 'status', 'inbox_status'],
  // api::lead-form-submission.lead-form-submission
  ['lead_form_submissions', 'status', 'inbox_status'],
  // api::consent-record.consent-record
  ['consent_records', 'locale', 'page_locale'],
  // plugin::publish-schedule.schedule
  ['publish_schedules', 'status', 'run_status'],
  // plugin::workflow-example.request
  ['workflow_example_requests', 'status', 'request_status'],
  // plugin::audit-log.log
  ['audit_logs', 'entry_id', 'entry_ref'],
  // plugin::auth-extras.auth-verification
  ['auth_verifications', 'meta', 'link_data'],
];

/** Postgres, MySQL and SQLite errors meaning "nothing to rename here". */
const PG_CODES = new Set(['42P01', '42703', '42701']);
const MYSQL_CODES = new Set(['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR', 'ER_DUP_FIELDNAME']);
const SQLITE_MESSAGE = /no such table|no such column|duplicate column name/i;

const isNoop = (error) =>
  PG_CODES.has(error && error.code) || MYSQL_CODES.has(error && error.code) || SQLITE_MESSAGE.test(String(error && error.message));

async function rename(knex, table, from, to) {
  try {
    // A savepoint: on Postgres a failed statement would abort the whole migration transaction.
    await knex.transaction((savepoint) => savepoint.raw('ALTER TABLE ?? RENAME COLUMN ?? TO ??', [table, from, to]));
    return true;
  } catch (error) {
    if (isNoop(error)) return false;
    throw error;
  }
}

async function renameAll(knex, pairs) {
  const done = [];
  for (const [table, from, to] of pairs) {
    if (await rename(knex, table, from, to)) done.push(`${table}.${from} -> ${to}`);
  }
  if (done.length) console.info(`[migration] reserved attribute names: renamed ${done.join(', ')}`);
}

module.exports = {
  RENAMES,
  async up(knex) {
    await renameAll(knex, RENAMES);
  },
  async down(knex) {
    await renameAll(
      knex,
      RENAMES.map(([table, from, to]) => [table, to, from]),
    );
  },
};
