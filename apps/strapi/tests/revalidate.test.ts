/**
 * Purge on publish (src/utils/revalidate.ts): Strapi calls the client's
 * POST /api/revalidate, with the secret, when public content changes, and
 * has called it by the time the document action returns.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';

import { startStrapi } from './harness.ts';

const SECRET = 'test-revalidate-secret';

interface Call {
  authorization?: string;
  body: { uid?: string; action?: string };
}

let app: Awaited<ReturnType<typeof startStrapi>>;
let clientServer: http.Server;
let calls: Call[] = [];

const metadata = { metaTitle: 'Title', metaDescription: 'Description' };

before(async () => {
  // The client's revalidate route, recording what Strapi sends.
  clientServer = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    if (req.method === 'POST' && req.url === '/api/revalidate') {
      calls.push({ authorization: req.headers.authorization, body: raw ? JSON.parse(raw) : {} });
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"purged":true}');
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => clientServer.listen(0, '127.0.0.1', resolve));
  const { port } = clientServer.address() as AddressInfo;
  app = await startStrapi({ env: { CLIENT_REVALIDATE_URL: `http://127.0.0.1:${port}/api/revalidate`, REVALIDATE_SECRET: SECRET } });
});

after(async () => {
  await app?.stop();
  await new Promise<void>((resolve) => clientServer.close(() => resolve()));
});

beforeEach(() => {
  calls = [];
});

describe('purge on publish', () => {
  it('calls the client when an article is published, with the secret, before publish returns', async () => {
    const articles = app.strapi.documents('api::article.article');
    const draft = await articles.create({ locale: 'en', data: { title: 'Cache test', slug: 'cache-test', metadata } });
    assert.equal(calls.length, 0, 'saving a draft changes nothing public');

    await articles.publish({ documentId: draft.documentId, locale: 'en' });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].authorization, `Bearer ${SECRET}`);
    assert.deepEqual(calls[0].body, { uid: 'api::article.article', action: 'publish' });

    await articles.update({ documentId: draft.documentId, locale: 'en', data: { title: 'Cache test, edited' } });
    assert.equal(calls.length, 1, 'editing the draft of a published article changes nothing public');

    await articles.unpublish({ documentId: draft.documentId, locale: 'en' });
    await articles.delete({ documentId: draft.documentId, locale: 'en' });
    assert.deepEqual(
      calls.map((call) => call.body.action),
      ['publish', 'unpublish', 'delete'],
    );
  });

  it('calls it when the global settings change (no draft & publish)', async () => {
    const globals = app.strapi.documents('api::global.global');
    const global = await globals.create({ locale: 'en', data: { metaTitleSuffix: 'Acme' } });
    assert.equal(calls.length, 1, 'created: live at once');
    await globals.update({ documentId: global.documentId, locale: 'en', data: { metaTitleSuffix: 'Acme Corp' } });
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].body, { uid: 'api::global.global', action: 'update' });
  });

  it('calls it when an author or a tag is saved or deleted (their pages, and the articles that show them)', async () => {
    const authors = app.strapi.documents('api::author.author');
    const author = await authors.create({ locale: 'en', data: { name: 'Cache Author', slug: 'cache-author' } });
    await authors.update({ documentId: author.documentId, locale: 'en', data: { role: 'Editor' } });
    const tags = app.strapi.documents('api::tag.tag');
    const tag = await tags.create({ locale: 'en', data: { name: 'Cache tag', slug: 'cache-tag' } });
    await tags.delete({ documentId: tag.documentId, locale: 'en' });
    assert.deepEqual(
      calls.map((call) => `${call.body.uid} ${call.body.action}`),
      ['api::author.author create', 'api::author.author update', 'api::tag.tag create', 'api::tag.tag delete'],
    );
  });

  it('calls it when a navigation menu is written', async () => {
    const navigations = app.strapi.db.query('plugin::navigation.navigation');
    const existing = await navigations.findOne({});
    if (existing) await navigations.update({ where: { id: existing.id }, data: { name: `${existing.name}` } });
    else await navigations.create({ data: { name: 'Cache nav', slug: 'cache-nav', locale: 'en', visible: true } });
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.ok(calls.length >= 1, 'a purge for the navigation write');
    assert.match(calls[0].body.uid ?? '', /^plugin::navigation\./);
  });

  it('calls it when a form is published, and not for its draft or submissions', async () => {
    const forms = app.strapi.plugin('forms').service('forms');
    const { EXAMPLE_FORMS } = app.requireDist('src/plugins/forms/server/examples.js');
    const form = await forms.create({ name: 'Cache form', slug: 'cache-form', definition: EXAMPLE_FORMS[2].definition() });
    await forms.update(form, { name: 'Cache form (draft)' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(calls.length, 0, 'a draft form is not on the site');
    await forms.publish(form);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body, { uid: 'plugin::forms.form', action: 'publish' });
  });

  it('does not call it for a contact message', async () => {
    await app.strapi.documents('api::contact-message.contact-message').create({
      data: { name: 'Visitor', email: 'visitor@example.com', message: 'Hello there, this is a message.', consent: true },
    });
    assert.equal(calls.length, 0);
  });
});
