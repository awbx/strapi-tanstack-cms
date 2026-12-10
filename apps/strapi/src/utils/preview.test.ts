import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createPreviewHandler, localizedPath, previewConfig, previewPath } from './preview.ts';

describe('previewConfig', () => {
  it('is off without the client URL or the secret', () => {
    assert.deepEqual(previewConfig({ clientUrl: 'http://localhost:3000' }), { enabled: false });
    assert.deepEqual(previewConfig({ secret: 's' }), { enabled: false });
    assert.deepEqual(previewConfig({ clientUrl: 'not a url', secret: 's' }), { enabled: false });
  });

  it('allows only the client origin', () => {
    const config = previewConfig({ clientUrl: 'https://site.example/some/path', secret: 's' });
    assert.equal(config.enabled, true);
    assert.deepEqual(config.config?.allowedOrigins, ['https://site.example']);
  });
});

describe('previewPath', () => {
  it('maps slugs to client routes, escaped', () => {
    assert.equal(previewPath('api::page.page', ''), '/');
    assert.equal(previewPath('api::page.page', 'a b'), '/a%20b');
    assert.equal(previewPath('api::article.article', 'x/../y'), '/articles/x%2F..%2Fy');
    assert.equal(previewPath('api::event.event', 'e'), '/events/e');
  });

  it('has none for other types or a missing slug', () => {
    assert.equal(previewPath('api::category.category', 'news'), null);
    assert.equal(previewPath('api::article.article', ''), null);
    assert.equal(previewPath('api::article.article', null), null);
    assert.equal(previewPath('api::page.page', undefined), null);
  });
});

describe('createPreviewHandler', () => {
  it('looks the document up in the requested locale and status', async () => {
    const calls: unknown[] = [];
    const handler = createPreviewHandler({
      clientUrl: 'https://site.example',
      secret: 's',
      find: async (uid, params) => {
        calls.push({ uid, ...params });
        return { slug: 'bonjour' };
      },
      defaultLocale: async () => 'en',
    });
    const url = new URL((await handler('api::article.article', { documentId: 'd1', locale: 'fr', status: 'published' }))!);
    assert.deepEqual(calls, [{ uid: 'api::article.article', documentId: 'd1', locale: 'fr', status: 'published' }]);
    // The client's URL in that language.
    assert.equal(url.searchParams.get('path'), '/fr/articles/bonjour');
    assert.equal(url.searchParams.get('locale'), 'fr');
    assert.equal(url.searchParams.get('status'), 'published');
    assert.equal(await handler('api::global.global', { documentId: 'g' }), null);
    assert.equal(calls.length, 1, 'no lookup for types without a page');
  });
});

describe('localizedPath', () => {
  it('prefixes every locale but the default one', () => {
    assert.equal(localizedPath('/about', 'en', 'en'), '/about');
    assert.equal(localizedPath('/about', 'fr', 'en'), '/fr/about');
    assert.equal(localizedPath('/', 'fr', 'en'), '/fr');
    assert.equal(localizedPath('/articles/x', 'pt-BR', 'en'), '/pt-BR/articles/x');
    assert.equal(localizedPath('/about', undefined, 'en'), '/about');
    assert.equal(localizedPath('/about', 'fr', undefined), '/about');
  });
});
