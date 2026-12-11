/**
 * Preview: the admin's preview URLs (config/admin.ts, src/utils/preview.ts),
 * the client origin in the admin's CSP, and drafts kept off the public
 * Content API (only API tokens read them).
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { verifyPreviewGrant } from '@cms/shared/preview';

import { client, startStrapi } from './harness.ts';

const CLIENT = 'http://client.test';
const SECRET = 'test-preview-secret';

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;

const metadata = { metaTitle: 'Title', metaDescription: 'Description' };

async function allowFind(roleType: string, uid: string) {
  const role = await app.strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: roleType } });
  await app.strapi.db.query('plugin::users-permissions.permission').create({ data: { action: `${uid}.find`, role: role.id } });
}

/** What the admin's preview pane would open for the document. */
const previewUrl = (uid: string, params: Record<string, unknown>): Promise<string | undefined> =>
  app.strapi.plugin('content-manager').service('preview').getPreviewUrl(uid, params);

async function assertSignedEntry(url: string | undefined, expected: { path: string; status: string; locale?: string }) {
  assert.ok(url, 'no preview URL');
  const entry = new URL(url);
  assert.equal(`${entry.origin}${entry.pathname}`, `${CLIENT}/api/preview`);
  assert.equal(entry.searchParams.get('path'), expected.path);
  assert.equal(entry.searchParams.get('status'), expected.status);
  assert.equal(entry.searchParams.get('locale'), expected.locale ?? null);
  assert.ok(!url.includes(SECRET), 'the secret itself is never in the URL');
  const grant = {
    purpose: 'entry' as const,
    path: expected.path,
    status: expected.status as 'draft' | 'published',
    locale: expected.locale,
    expires: Number(entry.searchParams.get('expires')),
  };
  assert.equal(await verifyPreviewGrant(SECRET, grant, entry.searchParams.get('signature')!), true);
}

before(async () => {
  app = await startStrapi({ env: { CLIENT_URL: `${CLIENT}/`, PREVIEW_CLIENT_URL: `${CLIENT}/`, PREVIEW_SECRET: SECRET } });
  api = client(app.url);
});

after(async () => {
  await app?.stop();
});

describe('preview handler', () => {
  it('is enabled with the client as the only allowed origin', () => {
    const config = app.strapi.config.get('admin.preview');
    assert.equal(config.enabled, true);
    assert.deepEqual(config.config.allowedOrigins, [CLIENT]);
  });

  it('points pages, the home page, articles and events at their client routes', async () => {
    const docs = app.strapi.documents;
    const about = await docs('api::page.page').create({ data: { slug: 'about', shortName: 'About', metadata } });
    const home = await docs('api::page.page').create({ data: { slug: '', shortName: 'Home', metadata } });
    const article = await docs('api::article.article').create({ data: { title: 'Hello', slug: 'hello-world' } });
    const event = await docs('api::event.event').create({ data: { title: 'Meetup', slug: 'meetup', startDate: '2027-01-01T10:00:00.000Z' } });

    await assertSignedEntry(await previewUrl('api::page.page', { documentId: about.documentId, locale: 'en', status: 'draft' }), {
      path: '/about',
      status: 'draft',
      locale: 'en',
    });
    await assertSignedEntry(await previewUrl('api::page.page', { documentId: home.documentId, locale: 'en', status: 'draft' }), {
      path: '/',
      status: 'draft',
      locale: 'en',
    });
    await assertSignedEntry(await previewUrl('api::article.article', { documentId: article.documentId, locale: 'en', status: 'draft' }), {
      path: '/articles/hello-world',
      status: 'draft',
      locale: 'en',
    });
    await assertSignedEntry(await previewUrl('api::event.event', { documentId: event.documentId, status: 'draft' }), {
      path: '/events/meetup',
      status: 'draft',
    });

    await docs('api::article.article').publish({ documentId: article.documentId, locale: 'en' });
    await assertSignedEntry(await previewUrl('api::article.article', { documentId: article.documentId, locale: 'en', status: 'published' }), {
      path: '/articles/hello-world',
      status: 'published',
      locale: 'en',
    });
  });

  it('has no URL for other types, unknown documents or an unpublished published version', async () => {
    const category = await app.strapi.documents('api::category.category').create({ data: { name: 'News', slug: 'news' } });
    assert.equal(await previewUrl('api::category.category', { documentId: category.documentId, status: 'draft' }), null);
    assert.equal(await previewUrl('api::article.article', { documentId: 'missing', locale: 'en', status: 'draft' }), null);
    const draft = await app.strapi.documents('api::article.article').create({ data: { title: 'Draft only', slug: 'draft-only' } });
    assert.equal(await previewUrl('api::article.article', { documentId: draft.documentId, locale: 'en', status: 'published' }), null);
  });

  it('lets the admin frame the client (CSP frame-src)', async () => {
    const res = await fetch(`${app.url}/_health`);
    const csp = res.headers.get('content-security-policy') ?? '';
    const frameSrc = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('frame-src'));
    assert.ok(frameSrc?.split(/\s+/).includes(CLIENT), csp);
  });
});

describe('drafts on the Content API', () => {
  let token: string;
  let userJwt: string;

  before(async () => {
    await allowFind('public', 'api::article.article');
    await allowFind('authenticated', 'api::article.article');
    const docs = app.strapi.documents('api::article.article');
    const published = await docs.create({ data: { title: 'Public', slug: 'public-article' } });
    await docs.publish({ documentId: published.documentId, locale: 'en' });
    await docs.create({ data: { title: 'Secret draft', slug: 'secret-draft' } });

    token = (await app.strapi.service('admin::api-token').create({ name: 'preview', type: 'read-only', lifespan: null })).accessKey;

    const role = await app.strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'authenticated' } });
    const user = await app.strapi.db
      .query('plugin::users-permissions.user')
      .create({ data: { username: 'reader', email: 'reader@example.com', provider: 'local', confirmed: true, role: role.id } });
    userJwt = app.strapi.plugin('users-permissions').service('jwt').issue({ id: user.id });
  });

  const titles = (body: { data: Array<{ title: string }> }) => body.data.map((a) => a.title);

  it('still serves published documents to the public', async () => {
    const res = await api.get('/api/articles');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(titles(res.body).includes('Public'));
    assert.ok(!titles(res.body).includes('Secret draft'));
    assert.equal((await api.get('/api/articles?status=published')).status, 200);
  });

  it('refuses ?status=draft to the Public role and to signed-in users', async () => {
    const anonymous = await api.get('/api/articles?status=draft');
    assert.equal(anonymous.status, 403, JSON.stringify(anonymous.body));
    assert.equal((await api.get('/api/articles?status=draft&filters[slug][$eq]=secret-draft')).status, 403);
    assert.equal((await api.get('/api/articles?status=draft', { token: userJwt })).status, 403);
    assert.equal((await api.get('/api/articles', { token: userJwt })).status, 200);
  });

  it('refuses every spelling of status that is not exactly "published" (DRAFT, arrays, NUL)', async () => {
    const article = await app.strapi.db.query('api::article.article').findOne({ where: { slug: 'secret-draft' } });
    for (const query of ['status=DRAFT', 'status=dRaFt', 'status[0]=draft', 'status=draft%00', 'status=%20draft', 'status=anything']) {
      const list = await api.get(`/api/articles?${query}`);
      assert.equal(list.status, 403, `${query}: ${JSON.stringify(list.body)}`);
      assert.ok(!JSON.stringify(list.body).includes('Secret draft'), query);
      const one = await api.get(`/api/articles/${article.documentId}?${query}`);
      assert.equal(one.status, 403, `${query} (findOne): ${JSON.stringify(one.body)}`);
    }
    for (const type of ['pages', 'shared-sections', 'events']) {
      assert.equal((await api.get(`/api/${type}?status=DRAFT`)).status, 403, type);
    }
  });

  it('caps GraphQL page size and refuses deep nesting', async () => {
    const all = await api.post('/graphql', { query: '{ articles(pagination: { limit: -1 }) { title } }' });
    assert.ok((all.body.data?.articles?.length ?? 0) <= 100, JSON.stringify(all.body).slice(0, 300));
    let nested = 'title';
    for (let i = 0; i < 10; i++) nested = `authors { articles { ${nested} } }`;
    const deep = await api.post('/graphql', { query: `{ articles { ${nested} } }` });
    assert.ok(deep.body.errors?.length, 'a query 20 levels deep is refused');
    assert.match(JSON.stringify(deep.body.errors), /depth/i);
  });

  it('refuses drafts over GraphQL', async () => {
    const res = await api.post('/graphql', { query: '{ articles(status: DRAFT) { title } }' });
    assert.ok(!JSON.stringify(res.body).includes('Secret draft'), JSON.stringify(res.body));
    assert.ok(res.body.errors?.length, JSON.stringify(res.body));
  });

  it('serves drafts to an API token (the client preview)', async () => {
    const res = await api.get('/api/articles?status=draft&filters[slug][$eq]=secret-draft', { token });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(titles(res.body), ['Secret draft']);
  });

  it('leaves server code without a request alone', async () => {
    const drafts = await app.strapi.documents('api::article.article').findMany({ status: 'draft', filters: { slug: 'secret-draft' } });
    assert.equal(drafts.length, 1);
  });
});
