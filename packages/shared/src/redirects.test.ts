import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  findRedirect,
  indexRedirects,
  isBarePath,
  isReservedRedirectPath,
  normalizePath,
  normalizeRedirectFrom,
  normalizeRedirectTo,
  redirectLocation,
  redirectTargetPath,
} from './redirects.ts';

describe('normalizePath', () => {
  it('adds the leading slash, drops repeated and trailing slashes, decodes escapes', () => {
    assert.equal(normalizePath('blog/'), '/blog');
    assert.equal(normalizePath('//blog//2024///'), '/blog/2024');
    assert.equal(normalizePath('/'), '/');
    assert.equal(normalizePath(''), '/');
    assert.equal(normalizePath('/caf%C3%A9'), '/café');
    assert.equal(normalizePath('/100%'), '/100%');
  });
});

describe('normalizeRedirectFrom', () => {
  it('stores a bare path, the host left out', () => {
    assert.deepEqual(normalizeRedirectFrom(' /blog/ '), { ok: true, value: '/blog', error: '' });
    assert.deepEqual(normalizeRedirectFrom('https://old.example.com/news/item/#top'), { ok: true, value: '/news/item', error: '' });
    assert.deepEqual(normalizeRedirectFrom('fr/blog'), { ok: true, value: '/fr/blog', error: '' });
  });

  it('refuses empty values, query strings and reserved paths', () => {
    assert.equal(normalizeRedirectFrom('').ok, false);
    assert.equal(normalizeRedirectFrom(null).ok, false);
    assert.equal(normalizeRedirectFrom('/page.php?id=3').ok, false);
    for (const path of ['/api/articles', '/admin', '/_serverFn/x', '/assets/app.js', '/uploads/a.png', '/sitemap.xml', '/@vite/client']) {
      assert.equal(normalizeRedirectFrom(path).ok, false, path);
    }
  });
});

describe('normalizeRedirectTo', () => {
  it('keeps a path with its query and hash, or an absolute http(s) URL', () => {
    assert.deepEqual(normalizeRedirectTo('articles/'), { ok: true, value: '/articles', error: '' });
    assert.deepEqual(normalizeRedirectTo('/articles?tag=a#top'), { ok: true, value: '/articles?tag=a#top', error: '' });
    assert.deepEqual(normalizeRedirectTo('https://example.com/x'), { ok: true, value: 'https://example.com/x', error: '' });
  });

  it('refuses other schemes and empty values', () => {
    assert.equal(normalizeRedirectTo('javascript:alert(1)').ok, false);
    assert.equal(normalizeRedirectTo('mailto:a@b.c').ok, false);
    assert.equal(normalizeRedirectTo('  ').ok, false);
  });
});

describe('targets', () => {
  it('reads the site path a rule points at', () => {
    assert.equal(redirectTargetPath('/articles/?page=2'), '/articles');
    assert.equal(redirectTargetPath('https://example.com/a'), null);
    assert.equal(redirectTargetPath(null), null);
    assert.equal(isBarePath('/a'), true);
    assert.equal(isBarePath('/a?x=1'), false);
    assert.equal(isBarePath('https://example.com/a'), false);
  });

  it('knows the reserved paths', () => {
    assert.equal(isReservedRedirectPath('/api'), true);
    assert.equal(isReservedRedirectPath('/apis'), false);
    assert.equal(isReservedRedirectPath('/blog'), false);
  });
});

describe('findRedirect', () => {
  const table = indexRedirects([
    { from: '/blog', to: '/articles', type: 301 },
    { from: '/fr/blog', to: '/fr/articles', type: 302 },
    { from: '/old', to: null, type: 410 },
    { from: '/broken', to: null, type: 301 },
    { from: '/api/x', to: '/y', type: 301 },
    'junk',
  ]);

  it('matches the normalized path exactly', () => {
    assert.equal(findRedirect(table, '/blog')?.to, '/articles');
    assert.equal(findRedirect(table, '/blog/')?.to, '/articles');
    assert.equal(findRedirect(table, '/fr/blog')?.type, 302);
    assert.equal(findRedirect(table, '/Blog'), undefined);
    assert.equal(findRedirect(table, '/blog/post'), undefined);
    assert.deepEqual(findRedirect(table, '/old'), { from: '/old', to: null, type: 410 });
  });

  it('skips malformed rows and never matches reserved paths', () => {
    assert.equal(findRedirect(table, '/broken'), undefined);
    assert.equal(findRedirect(table, '/api/x'), undefined);
  });
});

describe('redirectLocation', () => {
  it('passes the query string on and encodes the target', () => {
    assert.equal(redirectLocation('/articles', '?utm=x'), '/articles?utm=x');
    assert.equal(redirectLocation('/articles?tag=a', '?utm=x'), '/articles?tag=a&utm=x');
    assert.equal(redirectLocation('/café#top', ''), '/caf%C3%A9#top');
    assert.equal(redirectLocation('https://example.com/a', '?b=1'), 'https://example.com/a?b=1');
  });
});
