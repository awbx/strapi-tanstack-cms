/**
 * The admin homepage stats (plugin dashboard-stats): each route's numbers on
 * fixtures made here, the permission checks (a role without read access gets
 * 403 and does not get the widget in its default layout), and the default
 * homepage layout.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { createRequire } from 'node:module';

import { client, startStrapi } from './harness.ts';

const require = createRequire(import.meta.url);

const DAY = 24 * 60 * 60 * 1000;
const ARTICLE = 'api::article.article';
const EVENT = 'api::event.event';
const PAGE = 'api::page.page';
const CATEGORY = 'api::category.category';
const MESSAGE = 'api::contact-message.contact-message';
const LEAD = 'api::lead-form-submission.lead-form-submission';
const USER = 'plugin::users-permissions.user';
const READ = 'plugin::content-manager.explorer.read';

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
let superToken: string;
let editorToken: string;
/** The example workflow's homepage widget is in the default layout when that plugin is on. */
let workflowWidget = false;

const get = (path: string, token = superToken) => api.get(path, { token });
const stats = async (widget: string, token = superToken) => {
  const res = await get(`/dashboard-stats/${widget}`, token);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data;
};

const metadata = (metaTitle = 'Title', metaDescription = 'Description') => ({ metaTitle, metaDescription });

async function seed(strapi: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
  await strapi.plugin('i18n').service('locales').create({ code: 'fr', name: 'French (fr)' });
  const docs = (uid: string) => strapi.documents(uid);

  // Articles: published, published then edited (modified), draft, and a French version of the first.
  // Publishing one locale also writes the other locale's draft (shared
  // fields), so Strapi then shows the French entry as modified.
  const a1 = await docs(ARTICLE).create({ data: { title: 'Alpha', slug: 'alpha', metadata: metadata() }, locale: 'en' });
  await docs(ARTICLE).update({ documentId: a1.documentId, locale: 'fr', data: { title: 'Alpha FR', slug: 'alpha-fr', metadata: metadata() } });
  await docs(ARTICLE).publish({ documentId: a1.documentId, locale: '*' });
  const a2 = await docs(ARTICLE).create({ data: { title: 'Beta', slug: 'beta', metadata: metadata('', '') }, locale: 'en' });
  await docs(ARTICLE).publish({ documentId: a2.documentId, locale: 'en' });
  await new Promise((r) => setTimeout(r, 5));
  await docs(ARTICLE).update({ documentId: a2.documentId, locale: 'en', data: { title: 'Beta, edited' } });
  // Gamma's cover has no alt text (the health widget counts it as in use).
  const noAlt = await strapi.db.query('plugin::upload.file').create({
    data: { name: 'no-alt', hash: 'no-alt', ext: '.x', mime: 'image/png', size: 30, url: '/uploads/no-alt', provider: 'local', alternativeText: null },
  });
  await docs(ARTICLE).create({ data: { title: 'Gamma', slug: 'gamma', coverImage: noAlt.id }, locale: 'en' });

  // Events: two upcoming (one draft only, one cancelled), one past.
  const now = Date.now();
  const e1 = await docs(EVENT).create({ data: { title: 'Soon', slug: 'soon', startDate: new Date(now + 2 * DAY), location: 'Lisbon', metadata: metadata() }, locale: 'en' });
  await docs(EVENT).publish({ documentId: e1.documentId, locale: 'en' });
  await docs(EVENT).create({ data: { title: 'Later', slug: 'later', startDate: new Date(now + 20 * DAY), eventStatus: 'cancelled', metadata: metadata() }, locale: 'en' });
  const e3 = await docs(EVENT).create({ data: { title: 'Gone', slug: 'gone', startDate: new Date(now - 10 * DAY), endDate: new Date(now - 10 * DAY + 3600000), metadata: metadata() }, locale: 'en' });
  await docs(EVENT).publish({ documentId: e3.documentId, locale: 'en' });

  // Pages: one in both locales, one only in English.
  const p1 = await docs(PAGE).create({ data: { shortName: 'About', slug: 'about', metadata: metadata() }, locale: 'en' });
  await docs(PAGE).update({ documentId: p1.documentId, locale: 'fr', data: { shortName: 'À propos', slug: 'about', metadata: metadata() } });
  await docs(PAGE).create({ data: { shortName: 'Pricing', slug: 'pricing', metadata: metadata() }, locale: 'en' });

  await docs(CATEGORY).create({ data: { name: 'News', slug: 'news' }, locale: 'en' });

  // Contact messages: 3 new, 1 read, 1 answered, 1 spam; one from 10 days ago.
  const message = (status: string, subject: string, createdAt?: Date) =>
    strapi.db.query(MESSAGE).create({
      data: { name: `Sender ${subject}`, email: 'a@example.com', subject, message: 'Hello', consent: true, inboxStatus: status, ...(createdAt && { createdAt }) },
    });
  await message('new', 'First');
  await message('new', 'Second');
  await message('new', 'Old', new Date(now - 10 * DAY));
  await message('read', 'Read one');
  await message('answered', 'Answered one');
  await message('spam', 'Buy now');
  await strapi.db.query(LEAD).create({ data: { email: 'lead@example.com', inboxStatus: 'seen' } });
  await strapi.db.query(LEAD).create({ data: { email: 'lead2@example.com' } });

  // End users.
  const role = await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'authenticated' } });
  const user = (data: Record<string, unknown>) =>
    strapi.db.query(USER).create({ data: { provider: 'local', confirmed: false, blocked: false, role: role.id, ...data } });
  await user({ username: 'u1', email: 'u1@example.com', confirmed: true, newsletter: true, profileCompletedAt: new Date() });
  await user({ username: 'u2', email: 'u2@example.com', confirmed: true });
  await user({ username: 'u3', email: 'u3@example.com', blocked: true, provider: 'google' });
  await user({ username: 'u4', email: 'u4@example.com', createdAt: new Date(now - 40 * DAY) });

  // Media: three images (one without alt text, used as Gamma's cover; one
  // whose alt text is its file name), one PDF, one video.
  const file = (name: string, mime: string, size: number, alternativeText: string | null) =>
    strapi.db.query('plugin::upload.file').create({
      data: { name, hash: name, ext: '.x', mime, size, url: `/uploads/${name}`, provider: 'local', alternativeText },
    });
  await file('photo', 'image/jpeg', 120.5, 'A photo');
  // 'no-alt' (Gamma's cover) is made with the articles.
  await file('IMG_0042.jpg', 'image/jpeg', 1, 'IMG_0042.jpg');
  await file('brochure', 'application/pdf', 800, null);
  await file('clip', 'video/mp4', 5000, null);

  // Navigation: one item to an existing page, one to a missing page, one to a missing article.
  const navigation = await strapi.db.query('plugin::navigation.navigation').create({ data: { name: 'Main', slug: 'main', visible: true, locale: 'en' } });
  const item = (title: string, path: string, order: number) =>
    strapi.db.query('plugin::navigation.navigation-item').create({
      data: { title, type: 'INTERNAL', path, uiRouterKey: title.toLowerCase(), order, menuAttached: true, collapsed: false, master: navigation.id },
    });
  await item('Home', '/', 1);
  await item('About', '/about', 2);
  await item('Careers', '/careers', 3);
  await item('Old post', '/articles/missing', 4);
  await item('Alpha', '/articles/alpha', 5);
  await item('Sign in', '/auth/sign-in', 6);

  // API tokens: one expiring in 7 days, one expired, one without expiry.
  const tokens = strapi.service('admin::api-token');
  await tokens.create({ name: 'Preview', type: 'read-only', lifespan: 7 * DAY });
  const old = await tokens.create({ name: 'Old import', type: 'full-access', lifespan: 7 * DAY });
  await strapi.db.query('admin::api-token').update({ where: { id: old.id }, data: { expiresAt: new Date(now - DAY) } });
  await tokens.create({ name: 'Forever', type: 'read-only', lifespan: null });
}

/** An admin role that can only read articles in the content manager. */
async function createEditor(strapi: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const role = await strapi.service('admin::role').create({ name: 'Article reader', description: 'Articles only' });
  await strapi.service('admin::role').assignPermissions(role.id, [
    { action: READ, subject: ARTICLE, properties: { fields: ['title', 'slug'], locales: ['en', 'fr'] }, conditions: [] },
  ]);
  await strapi.service('admin::user').create({
    email: 'reader@example.com',
    firstname: 'Rea',
    lastname: 'Der',
    password: 'Reader-password-1',
    isActive: true,
    roles: [role.id],
  });
  const login = await api.post('/admin/login', { email: 'reader@example.com', password: 'Reader-password-1' });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return login.body.data.token as string;
}

before(async () => {
  app = await startStrapi({
    beforeListen(strapi) {
      strapi.config.set('plugin::dashboard-stats.cacheTtl', 0);
      workflowWidget = Boolean(strapi.plugin('workflow-example'));
    },
  });
  api = client(app.url);
  const register = await api.post('/admin/register-admin', {
    email: 'admin@example.com',
    firstname: 'Ada',
    lastname: 'Admin',
    password: 'Admin-password-1',
  });
  assert.equal(register.status, 200, JSON.stringify(register.body));
  superToken = register.body.data.token;
  await seed(app.strapi);
  editorToken = await createEditor(app.strapi);
});

after(async () => {
  await app?.stop();
});

describe('dashboard stats routes', () => {
  it('counts entries per content type, status and locale', async () => {
    const data = await stats('content');
    assert.deepEqual(data.locales.map((l: { code: string; isDefault: boolean }) => [l.code, l.isDefault]), [['en', true], ['fr', false]]);
    const articles = data.types.find((t: { uid: string }) => t.uid === ARTICLE);
    assert.deepEqual(
      { documents: articles.documents, entries: articles.entries, published: articles.published, modified: articles.modified, draft: articles.draft },
      { documents: 3, entries: 4, published: 1, modified: 2, draft: 1 },
    );
    assert.deepEqual(articles.byLocale.fr, { entries: 1, published: 0, draft: 0, modified: 1 });
    assert.equal(articles.listUrl, `/content-manager/collection-types/${ARTICLE}`);
    const categories = data.types.find((t: { uid: string }) => t.uid === CATEGORY);
    assert.deepEqual([categories.entries, categories.published, categories.draftAndPublish], [1, 1, false]);
    assert.deepEqual(data.types.map((t: { uid: string }) => t.uid), [ARTICLE, EVENT, PAGE, CATEGORY]);
  });

  it('charts the last 30 days of activity and lists the last edits with their status', async () => {
    const data = await stats('activity');
    assert.equal(data.created.values.length, 30);
    // Drafts created today: 4 articles (3 en + 1 fr), 3 events, 3 pages, 1 category.
    assert.equal(data.created.values.at(-1), 11);
    assert.equal(data.totals.created, 11);
    // Published versions: 3 articles, 2 events.
    assert.equal(data.totals.published, 5);
    assert.equal(data.recent.length, 5);
    assert.deepEqual([data.recent[0].title, data.recent[0].typeLabel, data.recent[0].status], ['News', 'Category', null]);
    assert.equal(data.recent[1].title, 'Pricing');
  });

  it('lists upcoming events and counts past ones', async () => {
    const data = await stats('events');
    assert.deepEqual([data.upcoming, data.ongoing, data.past, data.unscheduled], [2, 0, 1, 0]);
    assert.deepEqual(data.next.map((e: { title: string }) => e.title), ['Soon', 'Later']);
    assert.deepEqual(data.next.map((e: { published: boolean; cancelled: boolean }) => [e.published, e.cancelled]), [[true, false], [false, true]]);
    assert.equal(data.next[0].location, 'Lisbon');
  });

  it('summarises the inbox and lead-form submissions', async () => {
    const data = await stats('inbox');
    assert.deepEqual(data.byStatus, { new: 3, read: 1, answered: 1, spam: 1 });
    assert.equal(data.total, 6);
    assert.equal(data.newThisWeek, 4, 'spam and the 10-day-old message left out');
    assert.equal(data.series.values.at(-1), 4);
    assert.equal(data.series.values.reduce((a: number, b: number) => a + b, 0), 5);
    assert.equal(data.latest.length, 5);
    assert.ok(!data.latest.some((m: { status: string }) => m.status === 'spam'));
    assert.match(data.latest[0].url, /^\/content-manager\/collection-types\/api::contact-message\.contact-message\/\w+$/);
    assert.deepEqual(data.leads, { total: 2, newThisWeek: 2, byStatus: { seen: 1, unset: 1 }, listUrl: `/content-manager/collection-types/${LEAD}` });
  });

  it('counts end users by state and sign-up provider', async () => {
    const data = await stats('users');
    assert.deepEqual(
      [data.total, data.newThisWeek, data.newThisMonth, data.confirmed, data.unconfirmed, data.blocked, data.profileCompleted, data.newsletter],
      [4, 3, 3, 2, 2, 1, 1, 1],
    );
    assert.deepEqual(data.providers, [{ provider: 'local', users: 3 }, { provider: 'google', users: 1 }]);
    assert.equal(data.series.values.at(-1), 3);
    assert.ok(Array.isArray(data.identities), 'auth-extras identities (on in tests)');
  });

  it('summarises the media library', async () => {
    const data = await stats('media');
    assert.equal(data.files, 5);
    assert.deepEqual(
      Object.fromEntries(Object.entries(data.byKind).map(([k, v]) => [k, (v as { count: number }).count])),
      { image: 3, video: 1, audio: 0, document: 1 },
    );
    assert.equal(data.totalBytes, Math.round((120.5 + 30 + 1 + 800 + 5000) * 1000));
    assert.deepEqual(data.largest.map((f: { name: string }) => f.name), ['clip', 'brochure', 'photo']);
    // No alt text, and a file name as alt text.
    assert.equal(data.imagesMissingAlt, 2);
    assert.equal(data.images, 3);
  });

  it('finds content health problems', async () => {
    const data = await stats('health');
    const articles = data.seo.find((s: { uid: string }) => s.uid === ARTICLE);
    // Latest versions: Alpha en/fr (complete), Beta (empty meta), Gamma (no metadata).
    assert.deepEqual([articles.entries, articles.missingMeta, articles.missingShareImage], [4, 2, 4]);
    assert.deepEqual(
      data.withoutCover.map((c: { uid: string; count: number }) => [c.uid, c.count]),
      [[ARTICLE, 3], [EVENT, 3]],
    );
    const single = Object.fromEntries(data.singleLocale.types.map((t: { uid: string; count: number; documents: number }) => [t.uid, [t.count, t.documents]]));
    assert.deepEqual(single[ARTICLE], [2, 3]);
    assert.deepEqual(single[PAGE], [1, 2]);
    assert.equal(data.navigation.checked, 6);
    assert.deepEqual(data.navigation.broken.map((b: { path: string }) => b.path).sort(), ['/articles/missing', '/careers']);
    // Images without usable alt text: 'no-alt' (Gamma's cover) and 'IMG_0042.jpg' (unused).
    assert.deepEqual(data.altText, { images: 3, missing: 2, inUse: 1, url: '/plugins/upload' });
    assert.ok(data.issues > 0);
  });

  it('describes the system and expiring API tokens without their keys', async () => {
    const res = await get('/dashboard-stats/system');
    assert.equal(res.status, 200);
    const data = res.body.data;
    assert.equal(data.strapiVersion, require('@strapi/strapi/package.json').version);
    assert.equal(data.nodeVersion, process.version);
    assert.equal(data.environment, 'test');
    assert.match(data.database, /^SQLite /);
    assert.ok(data.features.some((f: { key: string }) => f.key === 'auth'));
    assert.equal(data.apiTokens.total, await app.strapi.db.query('admin::api-token').count());
    assert.deepEqual(data.apiTokens.expiringSoon.map((t: { name: string }) => t.name), ['Preview']);
    assert.deepEqual(data.apiTokens.expired.map((t: { name: string }) => t.name), ['Old import']);
    assert.ok(!/accessKey|encryptedKey/.test(JSON.stringify(res.body)), 'no key material');
  });
});

describe('dashboard stats permissions', () => {
  it('needs a signed-in admin', async () => {
    for (const widget of ['content', 'inbox', 'system']) {
      const res = await api.get(`/dashboard-stats/${widget}`);
      assert.equal(res.status, 401, widget);
    }
  });

  it('answers a role only for the content types it can read', async () => {
    for (const widget of ['content', 'activity', 'health']) {
      const data = await stats(widget, editorToken);
      const uids = widget === 'health' ? data.seo.map((s: { uid: string }) => s.uid) : (data.types ?? []).map((t: { uid: string }) => t.uid);
      if (widget !== 'activity') assert.deepEqual(uids, [ARTICLE], widget);
    }
    const activity = await stats('activity', editorToken);
    assert.deepEqual(
      activity.recent.map((r: { title: string; status: string; locale: string }) => [r.title, r.locale, r.status]).sort(),
      [['Gamma', 'en', 'draft'], ['Beta, edited', 'en', 'modified'], ['Alpha', 'en', 'published'], ['Alpha FR', 'fr', 'modified']].sort(),
    );
    assert.equal(activity.totals.created, 4);
    const health = await stats('health', editorToken);
    assert.equal(health.navigation, null, 'no navigation access');
    assert.equal(health.altText, null, 'no media library access');
  });

  it('refuses the widgets of data the role cannot read (403)', async () => {
    for (const widget of ['events', 'inbox', 'users', 'media', 'system']) {
      const res = await get(`/dashboard-stats/${widget}`, editorToken);
      assert.equal(res.status, 403, widget);
    }
  });
});

describe('default homepage layout', () => {
  const rows = (widgets: Array<{ width: number }>) => {
    const out: number[] = [];
    let sum = 0;
    for (const { width } of widgets) {
      sum += width;
      if (sum === 12) {
        out.push(sum);
        sum = 0;
      } else assert.ok(sum < 12, 'no row overflows');
    }
    assert.equal(sum, 0, 'the last row is full');
    return out;
  };

  it('gives a super admin every widget, most actionable first, in full rows', async () => {
    const res = await get('/admin/homepage/layout');
    assert.equal(res.status, 200);
    const uids = res.body.data.widgets.map((w: { uid: string }) => w.uid);
    assert.deepEqual(uids, [
      'plugin::dashboard-stats.inbox',
      'plugin::dashboard-stats.health',
      'plugin::dashboard-stats.content',
      'plugin::dashboard-stats.events',
      'plugin::dashboard-stats.activity',
      'plugin::content-manager.last-published-entries',
      'plugin::dashboard-stats.users',
      'plugin::dashboard-stats.media',
      'plugin::dashboard-stats.system',
      // The example workflow's widget, when that plugin is installed and on.
      ...(workflowWidget ? ['plugin::workflow-example.requests'] : []),
    ]);
    rows(res.body.data.widgets);
    assert.deepEqual(
      res.body.data.widgets.map((w: { width: number }) => w.width),
      workflowWidget ? [6, 6, 8, 4, 6, 6, 6, 6, 6, 6] : [6, 6, 8, 4, 6, 6, 6, 6, 12],
    );
  });

  it('leaves out what a role cannot read and still fills the rows', async () => {
    const res = await get('/admin/homepage/layout', editorToken);
    const widgets = res.body.data.widgets;
    assert.deepEqual(widgets.map((w: { uid: string }) => w.uid), [
      'plugin::dashboard-stats.health',
      'plugin::dashboard-stats.content',
      'plugin::dashboard-stats.activity',
      'plugin::content-manager.last-published-entries',
    ]);
    rows(widgets);
  });

  it('keeps a layout the admin saved', async () => {
    const saved = { widgets: [{ uid: 'plugin::dashboard-stats.media', width: 12 }] };
    const put = await api.request('PUT', '/admin/homepage/layout', { body: saved, token: editorToken });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    const res = await get('/admin/homepage/layout', editorToken);
    assert.deepEqual(res.body.data.widgets, saved.widgets);
  });

  it('packs preferred widths into rows of 12', () => {
    const { packRows } = app.requireDist('src/plugins/dashboard-stats/shared/widgets.js');
    assert.deepEqual(packRows([6, 6, 8, 4]), [6, 6, 8, 4]);
    assert.deepEqual(packRows([8, 8]), [12, 12]);
    assert.deepEqual(packRows([4, 4, 8]), [6, 6, 12]);
    assert.deepEqual(packRows([4, 6, 4]), [4, 8, 12]);
    assert.deepEqual(packRows([6]), [12]);
    assert.deepEqual(packRows([4, 4, 4, 6]), [4, 4, 4, 12]);
  });
});
