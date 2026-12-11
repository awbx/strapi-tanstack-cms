/**
 * Admin audit log (plugin audit-log): content actions through the Content
 * Manager recorded with their actor and changed field names, bulk actions per
 * document, system actions, private inboxes, rolled-back transactions, media
 * files, admin sign-ins and accounts, the retention purge, and who may read
 * the log (routes and CSV export).
 *
 * SQLite by default; TEST_DATABASE_URL=postgres://… runs it on Postgres.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { client, startStrapi } from './harness.ts';

const ARTICLE = 'api::article.article';
const CONTACT = 'api::contact-message.contact-message';
const LOG = 'plugin::audit-log.log';
const DAY = 24 * 60 * 60 * 1000;
const CM = '/content-manager/collection-types';

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
let superToken: string;
let editorToken: string;
let editorId: number;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let strapi: any;

/** Rows written so far (after pending commit hooks and the write queue). */
async function logged(where: Record<string, unknown> = {}) {
  await strapi.db.settleTransactionHooks?.();
  await strapi.plugin('audit-log').service('recorder').flush();
  return strapi.db.query(LOG).findMany({ where, orderBy: [{ id: 'asc' }] });
}

async function adminUser(email: string, permissions: Array<Record<string, unknown>>) {
  const role = await strapi.service('admin::role').create({ name: email, description: email });
  await strapi.service('admin::role').assignPermissions(role.id, permissions);
  const user = await strapi.service('admin::user').create({ email, firstname: 'Ed', lastname: 'Itor', password: 'Editor-password-1', isActive: true, roles: [role.id] });
  const login = await api.post('/admin/login', { email, password: 'Editor-password-1' });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return { token: login.body.data.token as string, id: user.id as number };
}

const articlePermissions = ['read', 'create', 'update', 'delete', 'publish'].map((action) => ({
  action: `plugin::content-manager.explorer.${action}`,
  subject: ARTICLE,
  properties: action === 'delete' || action === 'publish' ? { locales: ['en', 'fr'] } : { fields: ['title', 'slug', 'excerpt', 'author', 'readingTime', 'category'], locales: ['en', 'fr'] },
  conditions: [],
}));

before(async () => {
  app = await startStrapi({
    env: {
      CRON_ENABLED: 'false',
      ...(process.env.TEST_DATABASE_URL && { DATABASE_CLIENT: 'postgres', DATABASE_URL: process.env.TEST_DATABASE_URL }),
    },
  });
  strapi = app.strapi;
  api = client(app.url);
  const register = await api.post('/admin/register-admin', { email: 'admin@example.com', firstname: 'Ada', lastname: 'Admin', password: 'Admin-password-1' });
  assert.equal(register.status, 200, JSON.stringify(register.body));
  superToken = register.body.data.token;
  await strapi.plugin('i18n').service('locales').create({ code: 'fr', name: 'French (fr)' });
  const editor = await adminUser('editor@example.com', articlePermissions);
  editorToken = editor.token;
  editorId = editor.id;
});

after(async () => {
  await app?.stop();
});

describe('content actions', () => {
  let documentId = '';

  it('records a create by an admin with who, what, the title, the locale and the IP', async () => {
    const res = await api.post(`${CM}/${ARTICLE}?locale=en`, { title: 'Audit one', slug: 'audit-one', excerpt: 'First' }, { token: editorToken });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    documentId = res.body.data.documentId;
    const [row] = await logged({ entryRef: documentId, action: 'create' });
    assert.ok(row, 'create recorded');
    assert.equal(row.actorType, 'admin');
    assert.equal(row.actorId, String(editorId));
    assert.equal(row.actorLabel, 'Ed Itor (editor@example.com)');
    assert.equal(row.contentType, ARTICLE);
    assert.equal(row.entryLocale, 'en');
    assert.equal(row.label, 'Audit one');
    assert.equal(row.changedFields, null);
    assert.ok(row.ip, 'ip recorded');
  });

  it('records an update with the names of the fields that changed only', async () => {
    // The Content Manager sends the whole entry: only title and excerpt differ.
    const current = await api.get(`${CM}/${ARTICLE}/${documentId}?locale=en`, { token: superToken });
    assert.equal(current.status, 200, JSON.stringify(current.body));
    const { title: _t, excerpt: _e, ...rest } = current.body.data;
    const res = await api.request('PUT', `${CM}/${ARTICLE}/${documentId}?locale=en`, { body: { ...rest, title: 'Audit one, edited', excerpt: 'Changed' }, token: superToken });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const [row] = await logged({ entryRef: documentId, action: 'update' });
    assert.ok(row, 'update recorded');
    assert.deepEqual([...row.changedFields].sort(), ['excerpt', 'title']);
    assert.equal(row.actorLabel, 'Ada Admin (admin@example.com)');
    assert.equal(row.label, 'Audit one, edited');
    // Values are not stored anywhere in the row.
    assert.ok(!JSON.stringify(row).includes('Changed'));
  });

  it('detects changes in components and relations by name', async () => {
    const category = await strapi.documents('api::category.category').create({ data: { name: 'Audit category', slug: 'audit-category' } });
    await strapi.documents(ARTICLE).update({ documentId, locale: 'en', data: { category: category.documentId, metadata: { metaTitle: 'Meta', metaDescription: 'Desc' } } });
    let [row] = (await logged({ entryRef: documentId, action: 'update' })).slice(-1);
    assert.deepEqual([...row.changedFields].sort(), ['category', 'metadata']);
    // Same values again: nothing changed (component rows may be recreated, ids differ), nothing recorded.
    const count = (await logged({ entryRef: documentId, action: 'update' })).length;
    await strapi.documents(ARTICLE).update({ documentId, locale: 'en', data: { category: category.documentId, metadata: { metaTitle: 'Meta', metaDescription: 'Desc' }, title: 'Audit one, edited' } });
    assert.equal((await logged({ entryRef: documentId, action: 'update' })).length, count);
    await strapi.documents(ARTICLE).update({ documentId, locale: 'en', data: { metadata: { metaTitle: 'Meta 2', metaDescription: 'Desc' } } });
    [row] = (await logged({ entryRef: documentId, action: 'update' })).slice(-1);
    assert.deepEqual(row.changedFields, ['metadata']);
  });

  it('records actions without a request as "system"', async () => {
    const rows = (await logged({ entryRef: documentId, action: 'update' })).slice(-1);
    assert.equal(rows[0].actorType, 'system');
    assert.equal(rows[0].actorLabel, 'system');
    assert.equal(rows[0].ip, null);
  });

  it('records publish, a new locale, unpublish and delete', async () => {
    const publish = await api.post(`${CM}/${ARTICLE}/${documentId}/actions/publish?locale=en`, {}, { token: editorToken });
    assert.equal(publish.status, 200, JSON.stringify(publish.body));
    const fr = await api.request('PUT', `${CM}/${ARTICLE}/${documentId}?locale=fr`, { body: { title: 'Audit un', slug: 'audit-un' }, token: editorToken });
    assert.equal(fr.status, 200, JSON.stringify(fr.body));
    const unpublish = await api.post(`${CM}/${ARTICLE}/${documentId}/actions/unpublish?locale=en`, {}, { token: editorToken });
    assert.equal(unpublish.status, 200, JSON.stringify(unpublish.body));
    const del = await api.request('DELETE', `${CM}/${ARTICLE}/${documentId}?locale=fr`, { token: editorToken });
    assert.equal(del.status, 200, JSON.stringify(del.body));

    const rows = await logged({ entryRef: documentId, actorId: String(editorId) });
    const actions = rows.map((r: { action: string; entryLocale: string }) => `${r.action}:${r.entryLocale}`);
    assert.deepEqual(actions, ['create:en', 'publish:en', 'create:fr', 'unpublish:en', 'delete:fr']);
    const deleted = rows.at(-1);
    assert.equal(deleted.label, 'Audit un', 'the title read before the delete');
  });

  it('records a bulk publish per document', async () => {
    const ids: string[] = [];
    for (const n of [1, 2]) {
      ids.push((await strapi.documents(ARTICLE).create({ locale: 'en', data: { title: `Bulk ${n}`, slug: `bulk-${n}` } })).documentId);
    }
    const res = await api.post(`${CM}/${ARTICLE}/actions/bulkPublish?locale=en`, { documentIds: ids }, { token: editorToken });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const rows = await logged({ action: 'publish', entryRef: { $in: ids } });
    assert.deepEqual(rows.map((r: { entryRef: string }) => r.entryRef).sort(), [...ids].sort());
    assert.ok(rows.every((r: { actorId: string; label: string }) => r.actorId === String(editorId) && r.label.startsWith('Bulk')));
  });

  it('records nothing for an action whose transaction rolls back', async () => {
    await assert.rejects(
      strapi.db.transaction(async () => {
        await strapi.documents(ARTICLE).create({ locale: 'en', data: { title: 'Rolled back', slug: 'rolled-back' } });
        throw new Error('rollback');
      }),
      /rollback/,
    );
    assert.equal((await logged({ label: 'Rolled back' })).length, 0);
  });

  it('keeps the action working when the audit write fails', async () => {
    const recorder = strapi.plugin('audit-log').service('recorder');
    const repo = strapi.db.query(LOG);
    assert.equal(repo, strapi.db.query(LOG), 'one repository per uid');
    const original = repo.createMany;
    repo.createMany = async () => {
      throw new Error('disk full');
    };
    let entry;
    try {
      entry = await strapi.documents(ARTICLE).create({ locale: 'en', data: { title: 'Still saved', slug: 'still-saved' } });
      await recorder.flush();
    } finally {
      repo.createMany = original;
    }
    assert.ok(await strapi.documents(ARTICLE).findOne({ documentId: entry.documentId, locale: 'en' }));
    assert.equal((await logged({ entryRef: entry.documentId })).length, 0);
  });
});

describe('private inboxes', () => {
  it('records admin actions on them without the entry title, and nothing done without an admin', async () => {
    await strapi.documents(CONTACT).create({ data: { name: 'Visitor Name', email: 'visitor@example.com', message: 'Hello there', consent: true, status: 'new' } });
    assert.equal((await logged({ contentType: CONTACT })).length, 0, 'system or public: not recorded');

    const res = await api.post(`${CM}/${CONTACT}`, { name: 'Typed by admin', email: 'someone@example.com', message: 'Phone call notes', consent: true }, { token: superToken });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const rows = await logged({ contentType: CONTACT });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].actorType, 'admin');
    assert.equal(rows[0].label, null);
    assert.ok(!JSON.stringify(rows[0]).includes('someone@example.com'));
  });
});

describe('media and admin accounts', () => {
  it('records an upload, an update of the file info and a delete', async () => {
    const form = new FormData();
    // A 1×1 PNG: the Media Library takes images and documents only (src/utils/upload.ts).
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    form.append('files', new Blob([png], { type: 'image/png' }), 'notes.png');
    const upload = await fetch(`${app.url}/upload`, { method: 'POST', headers: { authorization: `Bearer ${superToken}` }, body: form });
    assert.equal(upload.status, 201, await upload.clone().text());
    const [file] = await upload.json();
    const info = new FormData();
    info.append('fileInfo', JSON.stringify({ name: 'notes.png', alternativeText: 'Meeting notes', caption: null }));
    const update = await fetch(`${app.url}/upload?id=${file.id}`, { method: 'POST', headers: { authorization: `Bearer ${superToken}` }, body: info });
    assert.equal(update.status, 200, await update.clone().text());
    const del = await api.request('DELETE', `/upload/files/${file.id}`, { token: superToken });
    assert.equal(del.status, 200, JSON.stringify(del.body));

    const rows = await logged({ contentType: 'plugin::upload.file', entryRef: String(file.id) });
    assert.deepEqual(rows.map((r: { action: string }) => r.action), ['create', 'update', 'delete']);
    assert.deepEqual(rows[1].changedFields, ['alternativeText']);
    assert.equal(rows[0].label, 'notes.png');
    assert.equal(rows[0].actorLabel, 'Ada Admin (admin@example.com)');
  });

  it('records admin sign-ins, failed sign-ins of an existing account, and account changes', async () => {
    const ok = await api.post('/admin/login', { email: 'editor@example.com', password: 'Editor-password-1' });
    assert.equal(ok.status, 200);
    const bad = await api.post('/admin/login', { email: 'editor@example.com', password: 'wrong-password-1' });
    assert.equal(bad.status, 400);
    const unknown = await api.post('/admin/login', { email: 'nobody@example.com', password: 'wrong-password-1' });
    assert.equal(unknown.status, 400);

    const rows = await logged({ contentType: 'admin::user', entryRef: String(editorId) });
    const actions = rows.map((r: { action: string }) => r.action);
    assert.ok(actions.includes('login'), actions.join());
    const failed = rows.find((r: { action: string }) => r.action === 'login-failed');
    assert.ok(failed, 'failed login recorded');
    assert.equal(failed.actorLabel, 'Ed Itor (editor@example.com)');
    assert.equal(failed.label, 'invalid_credentials via local');
    assert.equal((await logged({ action: 'login-failed', label: { $contains: 'nobody' } })).length, 0);

    const created = await api.post('/admin/users', { email: 'new@example.com', firstname: 'New', lastname: 'Person', roles: [1] }, { token: superToken });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const newId = String(created.body.data.id);
    const editorRole = await strapi.db.query('admin::role').findOne({ where: { code: 'strapi-editor' } });
    const changed = await api.request('PUT', `/admin/users/${newId}`, { body: { roles: [editorRole.id] }, token: superToken });
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    const account = await logged({ contentType: 'admin::user', entryRef: newId });
    assert.deepEqual(account.map((r: { action: string }) => r.action), ['create', 'update']);
    assert.deepEqual(account[1].changedFields, ['roles']);
    assert.equal(account[1].label, 'new@example.com');
    assert.equal(account[1].actorLabel, 'Ada Admin (admin@example.com)');
  });
});

describe('retention', () => {
  it('deletes rows older than AUDIT_LOG_RETENTION_DAYS (180 by default) and keeps the rest', async () => {
    const recorder = strapi.plugin('audit-log').service('recorder');
    const now = new Date();
    await strapi.db.query(LOG).createMany({
      data: [
        { at: new Date(now.getTime() - 181 * DAY), action: 'update', actorType: 'system', actorLabel: 'system', label: 'old row' },
        { at: new Date(now.getTime() - 179 * DAY), action: 'update', actorType: 'system', actorLabel: 'system', label: 'recent row' },
      ],
    });
    await recorder.flush();
    const purged = await strapi.plugin('audit-log').service('logs').purge(now);
    assert.ok(purged >= 1);
    assert.equal((await logged({ label: 'old row' })).length, 0);
    assert.equal((await logged({ label: 'recent row' })).length, 1);
  });

  it('indexes the time column (sorting and purge)', async () => {
    if (strapi.db.dialect.client !== 'sqlite') return;
    const indexes = await strapi.db.connection.raw("PRAGMA index_list('audit_logs')");
    assert.ok(indexes.some((index: { name: string }) => index.name === 'audit_logs_at_idx'), JSON.stringify(indexes));
  });

  it('registers the purge as a Strapi cron job', () => {
    assert.ok(strapi.cron.jobs.some((job: { name: string }) => job.name === 'auditLogPurge'));
  });
});

describe('reading the log', () => {
  it('is forbidden without plugin::audit-log.read, also for the CSV export', async () => {
    assert.equal((await api.get('/audit-log/logs', { token: editorToken })).status, 403);
    assert.equal((await api.get('/audit-log/logs/export.csv', { token: editorToken })).status, 403);
    assert.equal((await api.get('/audit-log/filters', { token: editorToken })).status, 403);
    assert.equal((await api.get('/audit-log/logs')).status, 401);
  });

  it('lists newest first with filters and pagination for super admins', async () => {
    const res = await api.get(`/audit-log/logs?actor=admin:${editorId}&action=publish&contentType=${encodeURIComponent(ARTICLE)}&pageSize=2`, { token: superToken });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.length, 2);
    assert.equal(res.body.meta.pagination.total, 3);
    assert.equal(res.body.meta.pagination.pageCount, 2);
    const [first] = res.body.data;
    assert.equal(first.actor, 'Ed Itor (editor@example.com)');
    assert.equal(first.typeLabel, 'Article');
    assert.match(first.url, new RegExp(`^/content-manager/collection-types/${ARTICLE}/\\w+\\?plugins\\[i18n\\]\\[locale\\]=en$`));
    assert.ok(Date.parse(res.body.data[0].at) >= Date.parse(res.body.data[1].at));

    const future = await api.get(`/audit-log/logs?from=${encodeURIComponent(new Date(Date.now() + DAY).toISOString())}`, { token: superToken });
    assert.equal(future.body.meta.pagination.total, 0);
    assert.equal((await api.get('/audit-log/logs?action=nope', { token: superToken })).status, 400);

    const filters = await api.get('/audit-log/filters', { token: superToken });
    assert.equal(filters.status, 200);
    assert.ok(filters.body.data.actors.some((a: { value: string }) => a.value === `admin:${editorId}`));
    assert.ok(filters.body.data.contentTypes.some((t: { value: string; label: string }) => t.value === ARTICLE && t.label === 'Article'));
  });

  it('exports the filtered log as CSV', async () => {
    const res = await fetch(`${app.url}/audit-log/logs/export.csv?action=delete&contentType=${encodeURIComponent(ARTICLE)}`, { headers: { authorization: `Bearer ${superToken}` } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/csv/);
    const lines = (await res.text()).trim().split('\r\n');
    assert.equal(lines[0], 'time,actor,actor_type,actor_id,action,content_type,type,entry_id,locale,entry,changed_fields,ip');
    assert.equal(lines.length, 2);
    assert.match(lines[1], /,delete,api::article\.article,Article,\w+,fr,Audit un,/);
  });

  it('is readable by a role with "Read the audit log"', async () => {
    const auditor = await adminUser('auditor@example.com', [{ action: 'plugin::audit-log.read', subject: null, properties: {}, conditions: [] }]);
    const res = await api.get('/audit-log/logs?pageSize=1', { token: auditor.token });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.length, 1);
  });

  it('is not editable: hidden from the Content Manager, writes refused, no Content API', async () => {
    const model = strapi.contentTypes[LOG];
    assert.equal(model.pluginOptions['content-manager'].visible, false);
    const [row] = await logged();
    const edit = await api.request('PUT', `${CM}/${LOG}/${row.documentId}`, { body: { label: 'forged' }, token: superToken });
    assert.equal(edit.status, 403, JSON.stringify(edit.body));
    const remove = await api.request('DELETE', `${CM}/${LOG}/${row.documentId}`, { token: superToken });
    assert.equal(remove.status, 403, JSON.stringify(remove.body));
    const forged = await api.post(`${CM}/${LOG}`, { at: new Date().toISOString(), action: 'create', actorType: 'system' }, { token: superToken });
    assert.equal(forged.status, 403, JSON.stringify(forged.body));
    assert.equal((await logged({ label: 'forged' })).length, 0);
    assert.equal((await api.get('/api/audit-log/logs')).status, 404);
  });
});
