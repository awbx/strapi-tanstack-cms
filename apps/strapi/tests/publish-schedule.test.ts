/**
 * Scheduled publishing (plugin publish-schedule): publish then unpublish per
 * locale, missed jobs, the once-only claim with two runners, permissions,
 * the failure path, and that a scheduled publish runs the same document
 * middlewares, events and webhooks as the Publish button.
 *
 * Cron is off (CRON_ENABLED=false): each test runs the tick itself, with
 * `now` moved forward instead of waiting. SQLite by default;
 * TEST_DATABASE_URL=postgres://… runs it on Postgres.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

import { client, startStrapi } from './harness.ts';

const ARTICLE = 'api::article.article';
const EVENT = 'api::event.event';
const SCHEDULE = 'plugin::publish-schedule.schedule';
const READ = 'plugin::content-manager.explorer.read';
const UPDATE = 'plugin::content-manager.explorer.update';
const PUBLISH = 'plugin::content-manager.explorer.publish';
const MINUTE = 60_000;

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
let superToken: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let strapi: any;

/** Document Service calls seen by a middleware, as a search or cache hook would see them. */
const middlewareCalls: Array<{ uid: string; action: string; documentId?: string; locale?: string }> = [];
/** `entry.publish` / `entry.unpublish` on Strapi's event hub (what webhooks listen to). */
const events: Array<{ event: string; model: string; documentId: string; locale: string }> = [];
/** Webhook deliveries to our receiver. */
const deliveries: Array<{ event: string; model: string; documentId: string; locale: string }> = [];
let receiver: http.Server;
/** An article whose publish the test middleware refuses. */
let blockedId = '';

const scheduler = () => strapi.plugin('publish-schedule').service('scheduler');
const rows = () => strapi.db.query(SCHEDULE);
const docs = (uid = ARTICLE) => strapi.documents(uid);
const later = (ms: number) => new Date(Date.now() + ms);
let counter = 0;

/** An article with an English and a French draft. */
async function article(name?: string) {
  const title = name ?? `Story ${counter + 1}`;
  counter += 1;
  const en = await docs().create({ locale: 'en', data: { title, slug: `story-${counter}` } });
  await docs().update({ documentId: en.documentId, locale: 'fr', data: { title: `${title} FR`, slug: `story-${counter}` } });
  return en.documentId as string;
}

const isPublished = async (documentId: string, locale: string, uid = ARTICLE) =>
  Boolean(await docs(uid).findOne({ documentId, locale, status: 'published' }));

const schedule = (body: Record<string, unknown>, token = superToken) => api.post('/publish-schedule/schedules', body, { token });

const waitFor = async (check: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 25));
  }
  return true;
};

async function adminUser(email: string, permissions: Array<Record<string, unknown>>) {
  const role = await strapi.service('admin::role').create({ name: email, description: email });
  await strapi.service('admin::role').assignPermissions(role.id, permissions);
  await strapi.service('admin::user').create({ email, firstname: 'Ed', lastname: 'Itor', password: 'Editor-password-1', isActive: true, roles: [role.id] });
  const login = await api.post('/admin/login', { email, password: 'Editor-password-1' });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return login.body.data.token as string;
}

before(async () => {
  app = await startStrapi({
    env: {
      CRON_ENABLED: 'false',
      // TEST_DATABASE_URL=postgres://... runs this file on Postgres (an empty database).
      ...(process.env.TEST_DATABASE_URL && { DATABASE_CLIENT: 'postgres', DATABASE_URL: process.env.TEST_DATABASE_URL }),
    },
    beforeListen(s) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      s.documents.use(async (context: any, next: () => Promise<unknown>) => {
        if (['publish', 'unpublish'].includes(context.action)) {
          middlewareCalls.push({ uid: context.uid, action: context.action, documentId: context.params?.documentId, locale: context.params?.locale });
          // A hook that refuses (e.g. a failing search sync): the job fails with its message.
          if (context.action === 'publish' && context.params?.documentId === blockedId) throw new Error('Blocked by a test middleware');
        }
        return next();
      });
      for (const event of ['entry.publish', 'entry.unpublish']) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        s.eventHub.on(event, (payload: any) => {
          events.push({ event, model: payload.model, documentId: payload.entry?.documentId, locale: payload.entry?.locale });
        });
      }
    },
  });
  strapi = app.strapi;
  api = client(app.url);

  receiver = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw || '{}');
    deliveries.push({ event: body.event, model: body.model, documentId: body.entry?.documentId, locale: body.entry?.locale });
    res.writeHead(200).end();
  });
  const port = await new Promise<number>((resolve) => receiver.listen(0, '127.0.0.1', () => resolve((receiver.address() as AddressInfo).port)));

  const register = await api.post('/admin/register-admin', { email: 'admin@example.com', firstname: 'Ada', lastname: 'Admin', password: 'Admin-password-1' });
  assert.equal(register.status, 200, JSON.stringify(register.body));
  superToken = register.body.data.token;
  await strapi.plugin('i18n').service('locales').create({ code: 'fr', name: 'French (fr)' });

  const webhook = await api.post(
    '/admin/webhooks',
    { name: 'test', url: `http://127.0.0.1:${port}/hook`, headers: {}, events: ['entry.publish', 'entry.unpublish'] },
    { token: superToken },
  );
  assert.equal(webhook.status, 201, JSON.stringify(webhook.body));
});

after(async () => {
  await app?.stop();
  receiver?.close();
});

describe('scheduling from the admin', () => {
  it('publishes one locale at its time, then unpublishes it, leaving the other locale alone', async () => {
    const id = await article();
    const res = await schedule({ contentType: ARTICLE, documentId: id, locale: 'en', action: 'publish', at: later(5 * MINUTE).toISOString() });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.status, 'pending');
    assert.equal(res.body.data.locale, 'en');
    assert.equal(res.body.data.scheduledBy, 'Ada Admin');

    assert.deepEqual(await scheduler().tick(), [], 'nothing due yet');
    assert.equal(await isPublished(id, 'en'), false);

    const [run] = await scheduler().tick({ now: later(6 * MINUTE) });
    assert.deepEqual(run, { id: res.body.data.id, status: 'done' });
    assert.equal(await isPublished(id, 'en'), true);
    assert.equal(await isPublished(id, 'fr'), false, 'the French version stays a draft');

    const off = await schedule({ contentType: ARTICLE, documentId: id, locale: 'en', action: 'unpublish', at: later(10 * MINUTE).toISOString() });
    assert.equal(off.status, 200, JSON.stringify(off.body));
    await scheduler().tick({ now: later(11 * MINUTE) });
    assert.equal(await isPublished(id, 'en'), false);

    const entry = await api.get(`/publish-schedule/entry?contentType=${ARTICLE}&documentId=${id}&locale=en`, { token: superToken });
    assert.equal(entry.status, 200);
    assert.deepEqual(entry.body.data.pending, []);
    assert.deepEqual(entry.body.data.history.map((s: { action: string; status: string }) => [s.action, s.status]), [['unpublish', 'done'], ['publish', 'done']]);
    assert.equal(entry.body.data.canSchedule, true);
  });

  it('keeps each locale to its own schedule', async () => {
    const id = await article();
    await schedule({ contentType: ARTICLE, documentId: id, locale: 'fr', action: 'publish', at: later(MINUTE).toISOString() });
    await scheduler().tick({ now: later(2 * MINUTE) });
    assert.equal(await isPublished(id, 'fr'), true);
    assert.equal(await isPublished(id, 'en'), false);

    const en = await api.get(`/publish-schedule/entry?contentType=${ARTICLE}&documentId=${id}&locale=en`, { token: superToken });
    assert.deepEqual(en.body.data.history, [], 'the fr schedule is not listed under en');
  });

  it('replaces a pending time with a new one, and cancels', async () => {
    const id = await article();
    const first = await schedule({ contentType: ARTICLE, documentId: id, locale: 'en', action: 'publish', at: later(30 * MINUTE).toISOString() });
    const second = await schedule({ contentType: ARTICLE, documentId: id, locale: 'en', action: 'publish', at: later(60 * MINUTE).toISOString() });
    assert.equal((await rows().findOne({ where: { id: first.body.data.id } })).runStatus, 'cancelled');

    const cancel = await api.request('DELETE', `/publish-schedule/schedules/${second.body.data.id}`, { token: superToken });
    assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
    assert.equal(cancel.body.data.status, 'cancelled');
    assert.deepEqual(await scheduler().tick({ now: later(2 * 60 * MINUTE) }), []);
    assert.equal(await isPublished(id, 'en'), false);

    const again = await api.request('DELETE', `/publish-schedule/schedules/${second.body.data.id}`, { token: superToken });
    assert.equal(again.status, 400, 'only a pending schedule can be cancelled');
  });

  it('refuses times in the past, other locales than existing ones, and types without draft & publish', async () => {
    const id = await article();
    const past = await schedule({ contentType: ARTICLE, documentId: id, locale: 'en', action: 'publish', at: later(-10 * MINUTE).toISOString() });
    assert.equal(past.status, 400);
    assert.match(past.body.error.message, /future/);
    const noLocale = await schedule({ contentType: ARTICLE, documentId: id, action: 'publish', at: later(MINUTE).toISOString() });
    assert.equal(noLocale.status, 400);
    const missing = await schedule({ contentType: ARTICLE, documentId: id, locale: 'de', action: 'publish', at: later(MINUTE).toISOString() });
    assert.equal(missing.status, 404);
    const category = await schedule({ contentType: 'api::category.category', documentId: id, locale: 'en', action: 'publish', at: later(MINUTE).toISOString() });
    assert.equal(category.status, 400);
  });

  it('cancels the pending schedules of a deleted entry', async () => {
    const id = await article();
    const res = await schedule({ contentType: ARTICLE, documentId: id, locale: 'fr', action: 'publish', at: later(MINUTE).toISOString() });
    await docs().delete({ documentId: id, locale: '*' });
    assert.equal((await rows().findOne({ where: { id: res.body.data.id } })).runStatus, 'cancelled');
  });
});

describe('the runner', () => {
  it('runs schedules missed while Strapi was down, in their order', async () => {
    const id = await article();
    // Due an hour ago (publish) and half an hour ago (unpublish), never run.
    for (const [action, minutesAgo] of [['publish', 60], ['unpublish', 30]] as const) {
      await rows().create({ data: { contentType: ARTICLE, entryDocumentId: id, entryLocale: 'en', action, at: later(-minutesAgo * MINUTE), runStatus: 'pending', attempts: 0 } });
    }
    const results = await scheduler().tick();
    assert.deepEqual(results.map((r: { status: string }) => r.status), ['done', 'done']);
    assert.equal(await isPublished(id, 'en'), false, 'published, then unpublished');
    const calls = middlewareCalls.filter((c) => c.documentId === id).map((c) => c.action);
    assert.deepEqual(calls, ['publish', 'unpublish']);
  });

  it('runs a job once when two replicas tick at the same time', async () => {
    const ids = await Promise.all([1, 2, 3, 4, 5].map(() => article()));
    for (const id of ids) {
      await rows().create({ data: { contentType: ARTICLE, entryDocumentId: id, entryLocale: 'en', action: 'publish', at: later(-MINUTE), runStatus: 'pending', attempts: 0 } });
    }
    const now = new Date();
    const [a, b] = await Promise.all([scheduler().runDue(now, 'replica-a'), scheduler().runDue(now, 'replica-b')]);
    const ran = [...a, ...b].map((r: { id: number }) => r.id);
    assert.equal(ran.length, 5, `each job ran once (a: ${a.length}, b: ${b.length})`);
    assert.equal(new Set(ran).size, 5);
    const done = await rows().findMany({ where: { entryDocumentId: { $in: ids } } });
    assert.ok(done.every((r: { runStatus: string; attempts: number }) => r.runStatus === 'done' && r.attempts === 1));
    for (const id of ids) {
      assert.equal(middlewareCalls.filter((c) => c.documentId === id && c.action === 'publish').length, 1, 'published once');
    }
    // A claim on a row another runner holds fails.
    const row = done[0];
    assert.equal(await scheduler().claim({ id: row.id, attempts: 0 }, now, 'replica-c'), false);
  });

  it('puts a job left running by a dead process back once, then fails it', async () => {
    const id = await article();
    const stale = later(-60 * MINUTE);
    const row = await rows().create({
      data: { contentType: ARTICLE, entryDocumentId: id, entryLocale: 'en', action: 'publish', at: stale, runStatus: 'running', claimedAt: stale, claimedBy: 'dead', attempts: 1 },
    });
    const [run] = await scheduler().tick();
    assert.deepEqual(run, { id: row.id, status: 'done' });
    assert.equal((await rows().findOne({ where: { id: row.id } })).attempts, 2);

    const twice = await rows().create({
      data: { contentType: ARTICLE, entryDocumentId: id, entryLocale: 'fr', action: 'publish', at: stale, runStatus: 'running', claimedAt: stale, claimedBy: 'dead', attempts: 2 },
    });
    assert.deepEqual(await scheduler().tick(), []);
    const failed = await rows().findOne({ where: { id: twice.id } });
    assert.equal(failed.runStatus, 'failed');
    assert.match(failed.error, /Stopped while running/);
    assert.equal(await isPublished(id, 'fr'), false);
  });
});

describe('failures', () => {
  it('records a validation error, shows it in the admin, and does not retry it', async () => {
    // A draft can be saved without its required title; publishing it fails.
    const draft = await docs().create({ locale: 'en', data: { slug: `untitled-${++counter}` } });
    const res = await schedule({ contentType: ARTICLE, documentId: draft.documentId, locale: 'en', action: 'publish', at: later(MINUTE).toISOString() });
    assert.equal(res.status, 200, JSON.stringify(res.body));

    const [run] = await scheduler().tick({ now: later(2 * MINUTE) });
    assert.equal(run.status, 'failed');
    assert.match(run.error, /title/);
    assert.equal(await isPublished(draft.documentId, 'en'), false);

    assert.deepEqual(await scheduler().tick({ now: later(10 * MINUTE) }), [], 'not retried');
    const row = await rows().findOne({ where: { id: res.body.data.id } });
    assert.deepEqual([row.runStatus, row.attempts], ['failed', 1]);

    const entry = await api.get(`/publish-schedule/entry?contentType=${ARTICLE}&documentId=${draft.documentId}&locale=en`, { token: superToken });
    assert.equal(entry.body.data.history[0].status, 'failed');
    assert.match(entry.body.data.history[0].error, /title/);
    const upcoming = await api.get('/publish-schedule/upcoming', { token: superToken });
    assert.ok(upcoming.body.data.failed.some((f: { id: number }) => f.id === row.id), 'listed under failures on the dashboard');
  });

  it('fails with the message of a document middleware that refuses the publish', async () => {
    blockedId = await article();
    await rows().create({ data: { contentType: ARTICLE, entryDocumentId: blockedId, entryLocale: 'en', action: 'publish', at: later(-MINUTE), runStatus: 'pending', attempts: 0 } });
    const [run] = await scheduler().tick();
    assert.equal(run.status, 'failed');
    assert.match(run.error, /Blocked by a test middleware/);
  });
});

describe('same effects as the Publish button', () => {
  it('runs the document middlewares and sends the entry.publish / entry.unpublish webhooks', async () => {
    const manualId = await article('Manual');
    const scheduledId = await article('Scheduled');

    // By hand, through the Content Manager's admin API.
    const manual = await api.post(`/content-manager/collection-types/${ARTICLE}/${manualId}/actions/publish?locale=en`, {}, { token: superToken });
    assert.equal(manual.status, 200, JSON.stringify(manual.body));
    // Scheduled.
    await schedule({ contentType: ARTICLE, documentId: scheduledId, locale: 'en', action: 'publish', at: later(MINUTE).toISOString() });
    await scheduler().tick({ now: later(2 * MINUTE) });

    const shape = (id: string) => ({
      middleware: middlewareCalls.filter((c) => c.documentId === id).map((c) => [c.uid, c.action, c.locale]),
      events: events.filter((e) => e.documentId === id).map((e) => [e.event, e.model, e.locale]),
    });
    assert.deepEqual(shape(scheduledId), shape(manualId));
    assert.deepEqual(shape(scheduledId), { middleware: [[ARTICLE, 'publish', 'en']], events: [['entry.publish', 'article', 'en']] });

    assert.ok(await waitFor(() => deliveries.some((d) => d.documentId === scheduledId && d.event === 'entry.publish')), 'webhook delivered');
    assert.ok(await waitFor(() => deliveries.some((d) => d.documentId === manualId && d.event === 'entry.publish')));
    assert.equal(deliveries.filter((d) => d.documentId === scheduledId).length, 1, 'one delivery, not two');

    await schedule({ contentType: ARTICLE, documentId: scheduledId, locale: 'en', action: 'unpublish', at: later(MINUTE).toISOString() });
    await scheduler().tick({ now: later(2 * MINUTE) });
    assert.ok(await waitFor(() => deliveries.some((d) => d.documentId === scheduledId && d.event === 'entry.unpublish' && d.locale === 'en')));
  });

  it('works on other draft & publish types (events)', async () => {
    const event = await docs(EVENT).create({ locale: 'en', data: { title: 'Launch', slug: `launch-${++counter}`, startDate: later(24 * 60 * MINUTE) } });
    await schedule({ contentType: EVENT, documentId: event.documentId, locale: 'en', action: 'publish', at: later(MINUTE).toISOString() });
    await scheduler().tick({ now: later(2 * MINUTE) });
    assert.equal(await isPublished(event.documentId, 'en', EVENT), true);
  });
});

describe('permissions', () => {
  let enPublisher: string;
  let reader: string;

  before(async () => {
    // May read and edit both locales, publish only English.
    enPublisher = await adminUser('en-publisher@example.com', [
      { action: READ, subject: ARTICLE, properties: { fields: ['title', 'slug'], locales: ['en', 'fr'] }, conditions: [] },
      { action: UPDATE, subject: ARTICLE, properties: { fields: ['title', 'slug'], locales: ['en', 'fr'] }, conditions: [] },
      { action: PUBLISH, subject: ARTICLE, properties: { locales: ['en'] }, conditions: [] },
    ]);
    reader = await adminUser('reader@example.com', [
      { action: READ, subject: ARTICLE, properties: { fields: ['title', 'slug'], locales: ['en', 'fr'] }, conditions: [] },
    ]);
  });

  it('lets a role schedule only what it can publish', async () => {
    const id = await article();
    const en = await schedule({ contentType: ARTICLE, documentId: id, locale: 'en', action: 'publish', at: later(MINUTE).toISOString() }, enPublisher);
    assert.equal(en.status, 200, JSON.stringify(en.body));
    const fr = await schedule({ contentType: ARTICLE, documentId: id, locale: 'fr', action: 'publish', at: later(MINUTE).toISOString() }, enPublisher);
    assert.equal(fr.status, 403);
    const event = await docs(EVENT).create({ locale: 'en', data: { title: 'Other type', slug: `other-${++counter}` } });
    const otherType = await schedule({ contentType: EVENT, documentId: event.documentId, locale: 'en', action: 'publish', at: later(MINUTE).toISOString() }, enPublisher);
    assert.equal(otherType.status, 403);

    const byReader = await schedule({ contentType: ARTICLE, documentId: id, locale: 'en', action: 'unpublish', at: later(MINUTE).toISOString() }, reader);
    assert.equal(byReader.status, 403);
    const view = await api.get(`/publish-schedule/entry?contentType=${ARTICLE}&documentId=${id}&locale=en`, { token: reader });
    assert.equal(view.status, 200);
    assert.equal(view.body.data.canSchedule, false);
    assert.equal(view.body.data.pending.length, 1, 'a reader sees what is scheduled');
    const cancel = await api.request('DELETE', `/publish-schedule/schedules/${en.body.data.id}`, { token: reader });
    assert.equal(cancel.status, 403);

    const frView = await api.get(`/publish-schedule/entry?contentType=${ARTICLE}&documentId=${id}&locale=fr`, { token: enPublisher });
    assert.equal(frView.body.data.canSchedule, false);
  });

  it('lists upcoming schedules of the types the user can read only', async () => {
    const id = await article();
    await schedule({ contentType: ARTICLE, documentId: id, locale: 'en', action: 'publish', at: later(2 * 24 * 60 * MINUTE).toISOString() });
    const event = await docs(EVENT).create({ locale: 'en', data: { title: 'Hidden', slug: `hidden-${++counter}` } });
    await schedule({ contentType: EVENT, documentId: event.documentId, locale: 'en', action: 'publish', at: later(60 * MINUTE).toISOString() });
    await schedule({ contentType: ARTICLE, documentId: id, locale: 'en', action: 'unpublish', at: later(30 * 24 * 60 * MINUTE).toISOString() });

    const all = await api.get('/publish-schedule/upcoming?days=7', { token: superToken });
    assert.equal(all.status, 200);
    const mine = all.body.data.upcoming.filter((s: { documentId: string }) => s.documentId === id || s.documentId === event.documentId);
    assert.deepEqual(mine.map((s: { title: string; action: string }) => [s.title, s.action]), [['Hidden', 'publish'], [`Story ${counter - 1}`, 'publish']]);
    assert.match(mine[1].url, new RegExp(`/content-manager/collection-types/${ARTICLE}/${id}\\?plugins\\[i18n\\]\\[locale\\]=en`));

    const limited = await api.get('/publish-schedule/upcoming', { token: reader });
    assert.equal(limited.status, 200);
    assert.ok(limited.body.data.upcoming.every((s: { contentType: string }) => s.contentType === ARTICLE));

    const anonymous = await api.get('/publish-schedule/upcoming');
    assert.equal(anonymous.status, 401);
  });
});
