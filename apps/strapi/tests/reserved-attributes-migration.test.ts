/**
 * database/migrations/*.rename-reserved-attributes.js: a database from before
 * the renames (`status`, `locale`, `meta`, `entry_id` columns, the schema
 * Strapi stored for them, the migration not run yet) keeps its values after
 * a boot of this version.
 *
 * Runs on SQLite. On Postgres too with MIGRATION_TEST_DATABASE_URL set to an
 * empty database (`postgres://user:pass@host:port/db`).
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import { startStrapi } from './harness.ts';

const appDir = path.resolve(import.meta.dirname, '..');
const { RENAMES } = createRequire(import.meta.url)('../database/migrations/2026.12.11T00.00.00.rename-reserved-attributes.js') as {
  RENAMES: Array<[string, string, string]>;
};
const MIGRATION = '2026.12.11T00.00.00.rename-reserved-attributes.js';

const pgUrl = process.env.MIGRATION_TEST_DATABASE_URL;
const dbFile = `.tmp/test-migration-${randomUUID()}.db`;
const env: Record<string, string> = pgUrl
  ? { DATABASE_CLIENT: 'postgres', DATABASE_URL: pgUrl, DATABASE_SSL: 'false' }
  : { DATABASE_FILENAME: dbFile };

after(() => {
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path.join(appDir, `${dbFile}${suffix}`), { force: true });
});

const now = new Date();
const doc = () => randomUUID().replace(/-/g, '').slice(0, 24);

/** Rows as the old version stored them (old column names), and what each attribute holds after the boot. */
const OLD_ROWS = [
  {
    table: 'newsletter_subscribers',
    uid: 'api::newsletter-subscriber.newsletter-subscriber',
    row: { email: 'old-reader@example.com', status: 'subscribed', source: 'footer', locale: 'fr' },
    expect: { subscriptionStatus: 'subscribed', preferredLocale: 'fr' },
  },
  {
    table: 'contact_messages',
    uid: 'api::contact-message.contact-message',
    row: { name: 'Ada', email: 'ada@example.com', message: 'Hello', consent: true, status: 'answered' },
    expect: { inboxStatus: 'answered' },
  },
  {
    table: 'lead_form_submissions',
    uid: 'api::lead-form-submission.lead-form-submission',
    row: { email: 'lead@example.com', status: 'contacted', location: 'home' },
    expect: { inboxStatus: 'contacted' },
  },
  {
    table: 'consent_records',
    uid: 'api::consent-record.consent-record',
    row: { consent_id: 'visitor-0001', policy_version: 1, preferences: true, analytics: false, marketing: false, locale: 'fr' },
    expect: { pageLocale: 'fr' },
  },
  {
    table: 'publish_schedules',
    uid: 'plugin::publish-schedule.schedule',
    row: { content_type: 'api::article.article', entry_document_id: 'abc', action: 'publish', at: new Date(now.getTime() + 864e5), status: 'cancelled' },
    expect: { runStatus: 'cancelled' },
  },
  {
    table: 'workflow_example_requests',
    uid: 'plugin::workflow-example.request',
    row: { kind: 'room', title: 'Offsite', status: 'in_review' },
    expect: { requestStatus: 'in_review' },
  },
  {
    table: 'audit_logs',
    uid: 'plugin::audit-log.log',
    row: { at: now, action: 'update', actor_type: 'system', actor_label: 'system', entry_id: 'entry-42' },
    expect: { entryRef: 'entry-42' },
  },
  {
    table: 'auth_verifications',
    uid: 'plugin::auth-extras.auth-verification',
    row: { type: 'magic_link', identifier: 'a@example.com', token_hash: 'hash', expires_at: now, attempts: 0, meta: JSON.stringify({ callbackURL: '/account' }) },
    expect: { linkData: { callbackURL: '/account' } },
  },
];

describe('rename-reserved-attributes migration', () => {
  it(`keeps the values of the renamed columns (${pgUrl ? 'postgres' : 'sqlite'})`, { timeout: 600_000 }, async () => {
    // 1. This version's schema, then turned back into the old one with data in it.
    const first = await startStrapi({ env });
    const present = await toOldSchema(first).finally(() => first.stop());

    // 2. Boot this version on it: the migration renames, the sync keeps the columns.
    const second = await startStrapi({ env });
    try {
      for (const { uid, row, expect } of present) {
        const found = await second.strapi.db.query(uid).findOne({ where: { [Object.keys(expect)[0]]: { $notNull: true } } });
        assert.ok(found, `${uid}: a row with the renamed attribute`);
        for (const [key, value] of Object.entries(expect)) {
          const actual = typeof value === 'object' && typeof found[key] === 'string' ? JSON.parse(found[key]) : found[key];
          assert.deepEqual(actual, value, `${uid}.${key} (row ${JSON.stringify(row)})`);
        }
      }
      const ran = await second.strapi.db.connection('strapi_migrations').where({ name: MIGRATION });
      assert.equal(ran.length, 1);
    } finally {
      await second.stop();
    }
  });
});

/** The database as the old version left it: old column names, the schema Strapi stored for them, the migration not run, a row in each table. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function toOldSchema(first: { strapi: any }) {
  const knex = first.strapi.db.connection;
  const present = OLD_ROWS.filter(({ uid }) => first.strapi.db.metadata.has(uid));
  assert.ok(present.length >= 6, `types present: ${present.map((r) => r.uid).join(', ')}`);

  // Strapi 5 gives every type a `locale` column (private): an attribute named `locale` was stored in
  // it, the one Strapi's documents index uses. There, the old version had no column of the new name.
  const sharesCoreColumn = (table: string, oldName: string) =>
    Boolean(first.strapi.db.metadata.get(present.find((r) => r.table === table)!.uid).attributes[oldName]);
  for (const [table, oldName, newName] of RENAMES) {
    if (!present.some((r) => r.table === table)) continue;
    if (sharesCoreColumn(table, oldName)) await knex.raw('ALTER TABLE ?? DROP COLUMN ??', [table, newName]);
    else await knex.raw('ALTER TABLE ?? RENAME COLUMN ?? TO ??', [table, newName, oldName]);
  }
  for (const { table, row } of present) {
    await knex(table).insert({ document_id: doc(), created_at: now, updated_at: now, ...row });
  }
  // What Strapi remembered of the old version's schema: the old column names.
  const stored = await knex('strapi_database_schema').first();
  const schema = typeof stored.schema === 'string' ? JSON.parse(stored.schema) : stored.schema;
  for (const table of schema.tables) {
    const names = new Set(table.columns.map((column: { name: string }) => column.name));
    // Both names: the old one is Strapi's own column, the new one did not exist.
    const added = new Set(RENAMES.filter(([t, from, to]) => t === table.name && names.has(from) && names.has(to)).map(([, , to]) => to));
    table.columns = table.columns.filter((column: { name: string }) => !added.has(column.name));
    for (const column of table.columns) {
      const rename = RENAMES.find(([t, , to]) => t === table.name && to === column.name);
      if (rename) column.name = rename[1];
    }
  }
  await knex('strapi_database_schema').where({ id: stored.id }).update({ schema: JSON.stringify(schema) });
  const deleted = await knex('strapi_migrations').where({ name: MIGRATION }).del();
  assert.equal(deleted, 1, 'the migration ran on the first boot');
  return present;
}
