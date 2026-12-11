/**
 * Redirects (src/utils/redirects.ts): validation on save (normalized paths,
 * `to` unless 410, unique `from`, no loops, chains collapsed), the automatic
 * redirect when a published slug changes (per locale, URL shapes of the
 * client), and GET /api/redirects/table.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { client, startStrapi } from './harness.ts';

const REDIRECT = 'api::redirect.redirect';
const ARTICLE = 'api::article.article';
const PAGE = 'api::page.page';
const EVENT = 'api::event.event';

const metadata = { metaTitle: 'Title', metaDescription: 'Description' };

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const docs = (uid: string): any => app.strapi.documents(uid);

/** All rules as `from → to (type)`, sorted. */
async function rules(): Promise<string[]> {
  const all = await app.strapi.db.query(REDIRECT).findMany({ select: ['from', 'to', 'type', 'enabled'] });
  return all.map((r: { from: string; to: string | null; type: string; enabled: boolean }) => `${r.from} → ${r.to ?? "-"} (${r.type.slice(-3)}${r.enabled ? '' : ', off'})`).sort();
}

const add = (data: Record<string, unknown>) => docs(REDIRECT).create({ data: { type: '301', ...data } });

/** The ValidationError's field and message. */
async function rejected(promise: Promise<unknown>): Promise<{ path: string; message: string }> {
  try {
    await promise;
  } catch (error) {
    const e = error as { name: string; message: string; details?: { errors?: Array<{ path: string[] }> } };
    assert.equal(e.name, 'ValidationError', e.message);
    return { path: e.details?.errors?.[0]?.path.join('.') ?? '', message: e.message };
  }
  assert.fail('expected a ValidationError');
}

before(async () => {
  app = await startStrapi();
  api = client(app.url);
  await app.strapi.db.query('plugin::i18n.locale').create({ data: { code: 'fr', name: 'French (fr)' } });
});

after(async () => {
  await app?.stop();
});

beforeEach(async () => {
  await app.strapi.db.query(REDIRECT).deleteMany({});
});

describe('saving a redirect', () => {
  it('normalizes the paths', async () => {
    await add({ from: 'https://old.example.com/Blog/', to: 'articles/' });
    await add({ from: '/old', type: '410', to: '/ignored' });
    assert.deepEqual(await rules(), ['/Blog → /articles (301)', '/old → - (410)']);
  });

  it('needs a target unless 410, a valid path, a unique from', async () => {
    assert.equal((await rejected(add({ from: '/a' }))).path, 'to');
    assert.equal((await rejected(add({ from: '/a', to: 'javascript:alert(1)' }))).path, 'to');
    assert.equal((await rejected(add({ from: '/a?x=1', to: '/b' }))).path, 'from');
    assert.equal((await rejected(add({ from: '/api/articles', to: '/b' }))).path, 'from');
    assert.equal((await rejected(add({ from: '/a', to: '/b', type: '307' }))).path, 'type');
    await add({ from: '/a', to: '/b' });
    const dup = await rejected(add({ from: '/a/', to: '/c' }));
    assert.equal(dup.path, 'from');
    assert.match(dup.message, /already has a redirect/);
  });

  it('refuses a redirect to itself and loops', async () => {
    assert.equal((await rejected(add({ from: '/a', to: '/a/' }))).path, 'to');
    await add({ from: '/a', to: '/b' });
    const loop = await rejected(add({ from: '/b', to: '/a' }));
    assert.equal(loop.path, 'to');
    assert.match(loop.message, /loop/);
  });

  it('collapses chains both ways: A → B, B → C gives A → C', async () => {
    await add({ from: '/b', to: '/c' });
    await add({ from: '/a', to: '/b' });
    assert.deepEqual(await rules(), ['/a → /c (301)', '/b → /c (301)']);

    await add({ from: '/c', to: '/d', type: '302' });
    assert.deepEqual(await rules(), ['/a → /d (301)', '/b → /d (301)', '/c → /d (302)']);
  });

  it('refuses pointing at a gone path; a disabled rule is no link of a chain', async () => {
    await add({ from: '/gone', type: '410' });
    assert.match((await rejected(add({ from: '/a', to: '/gone' }))).message, /gone/);
    await add({ from: '/off', to: '/x', enabled: false });
    await add({ from: '/a', to: '/off' });
    assert.ok((await rules()).includes('/a → /off (301)'));
  });

  it('checks updates against the stored rule', async () => {
    const rule = await add({ from: '/a', to: '/b' });
    await docs(REDIRECT).update({ documentId: rule.documentId, data: { type: '410' } });
    assert.deepEqual(await rules(), ['/a → - (410)']);
    assert.equal((await rejected(docs(REDIRECT).update({ documentId: rule.documentId, data: { type: '302' } }))).path, 'to');
    await docs(REDIRECT).update({ documentId: rule.documentId, data: { type: '302', to: '/c' } });
    assert.deepEqual(await rules(), ['/a → /c (302)']);
  });
});

describe('the admin', () => {
  it('describes the fields in the Content Manager', async () => {
    const contentTypes = app.strapi.plugin('content-manager').service('content-types');
    const configuration = await contentTypes.findConfiguration(contentTypes.findContentType(REDIRECT));
    assert.match(configuration.metadatas.from.edit.description, /old path/);
    assert.match(configuration.metadatas.type.edit.description, /gone_410/);
  });
});

describe('GET /api/redirects/table', () => {
  it('lists the enabled rules without notes, to anyone', async () => {
    await add({ from: '/a', to: '/b', note: 'internal' });
    await add({ from: '/gone', type: '410' });
    await add({ from: '/off', to: '/x', enabled: false });
    const res = await api.get('/api/redirects/table');
    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.data.sort((x: { from: string }, y: { from: string }) => x.from.localeCompare(y.from)),
      [
        { from: '/a', to: '/b', type: 301 },
        { from: '/gone', to: null, type: 410 },
      ],
    );
  });

  it('has no public find, and creating needs a token', async () => {
    assert.ok([404, 405].includes((await api.get('/api/redirects')).status));
    assert.ok([401, 403].includes((await api.post('/api/redirects', { data: { from: '/x', to: '/y' } })).status));
  });

  it('creates with an API token (bulk imports), with the same checks', async () => {
    const { accessKey } = await app.strapi.service('admin::api-token').create({ name: 'redirect import', type: 'full-access', lifespan: null });
    const created = await api.post('/api/redirects', { data: { from: '/x/', to: '/y', type: '302' } }, { token: accessKey });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const refused = await api.post('/api/redirects', { data: { from: '/z', to: '/z' } }, { token: accessKey });
    assert.equal(refused.status, 400);
    assert.deepEqual(await rules(), ['/x → /y (302)']);
  });
});

describe('slug changes of published content', () => {
  it('adds old → new when a published article is renamed, per locale, and no chain', async () => {
    const article = await docs(ARTICLE).create({ locale: 'en', status: 'published', data: { title: 'One', slug: 'one', metadata } });
    await docs(ARTICLE).update({ documentId: article.documentId, locale: 'fr', status: 'published', data: { title: 'Un', slug: 'un', metadata } });
    assert.deepEqual(await rules(), []);

    // A draft rename changes no URL; its publication does.
    await docs(ARTICLE).update({ documentId: article.documentId, locale: 'en', data: { slug: 'two' } });
    assert.deepEqual(await rules(), []);
    await docs(ARTICLE).publish({ documentId: article.documentId, locale: 'en' });
    assert.deepEqual(await rules(), ['/articles/one → /articles/two (301)']);

    // Renamed again (update + publish in one, as PUT /api/articles/:id does): still one hop.
    await docs(ARTICLE).update({ documentId: article.documentId, locale: 'en', status: 'published', data: { slug: 'three' } });
    assert.deepEqual(await rules(), ['/articles/one → /articles/three (301)', '/articles/two → /articles/three (301)']);

    // The French version: its own prefix.
    await docs(ARTICLE).update({ documentId: article.documentId, locale: 'fr', status: 'published', data: { slug: 'deux' } });
    assert.ok((await rules()).includes('/fr/articles/un → /fr/articles/deux (301)'));
  });

  it('removes the redirect of a URL that is live again', async () => {
    const event = await docs(EVENT).create({ locale: 'en', status: 'published', data: { title: 'Meetup', slug: 'meetup', startDate: new Date(), metadata } });
    await docs(EVENT).update({ documentId: event.documentId, locale: 'en', status: 'published', data: { slug: 'meetup-2' } });
    assert.deepEqual(await rules(), ['/events/meetup → /events/meetup-2 (301)']);
    await docs(EVENT).update({ documentId: event.documentId, locale: 'en', status: 'published', data: { slug: 'meetup' } });
    assert.deepEqual(await rules(), ['/events/meetup-2 → /events/meetup (301)']);

    // A new document on a redirected URL takes it back too.
    await add({ from: '/articles/fresh', to: '/articles' });
    await docs(ARTICLE).create({ locale: 'en', status: 'published', data: { title: 'Fresh', slug: 'fresh', metadata } });
    assert.ok(!(await rules()).some((r) => r.startsWith('/articles/fresh ')));
  });

  it('uses the page paths, and leaves the home page out', async () => {
    const page = await docs(PAGE).create({ locale: 'en', status: 'published', data: { shortName: 'About', slug: 'about', metadata } });
    await docs(PAGE).update({ documentId: page.documentId, locale: 'en', status: 'published', data: { slug: 'about-us' } });
    assert.deepEqual(await rules(), ['/about → /about-us (301)']);

    const home = await docs(PAGE).create({ locale: 'en', status: 'published', data: { shortName: 'Home', slug: '', metadata } });
    await docs(PAGE).update({ documentId: home.documentId, locale: 'en', status: 'published', data: { slug: 'start' } });
    assert.deepEqual(await rules(), ['/about → /about-us (301)']);
  });

  it('points existing redirects at the new URL', async () => {
    const article = await docs(ARTICLE).create({ locale: 'en', status: 'published', data: { title: 'Guide', slug: 'guide', metadata } });
    await add({ from: '/old-guide', to: '/articles/guide' });
    await docs(ARTICLE).update({ documentId: article.documentId, locale: 'en', status: 'published', data: { slug: 'guide-2' } });
    assert.deepEqual(await rules(), ['/articles/guide → /articles/guide-2 (301)', '/old-guide → /articles/guide-2 (301)']);
  });
});
