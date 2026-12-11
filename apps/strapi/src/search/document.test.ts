import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildSearchDocument } from './document.ts';
import { searchSettings } from './settings.ts';

const tiptap = (text: string) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

const article = {
  id: 7,
  documentId: 'abc123',
  locale: 'en',
  title: '  Hello   world ',
  slug: 'hello-world',
  excerpt: 'A short intro',
  content: tiptap('The full body of the article'),
  publishedAt: '2026-11-02T10:00:00.000Z',
  coverImage: { url: '/uploads/cover.jpg', alternativeText: 'A cover' },
  category: { name: 'News', slug: 'news' },
  metadata: { metaTitle: 'SEO title', metaDescription: 'SEO description', shareImage: null },
};

describe('buildSearchDocument', () => {
  it('maps an article: id, fields, url, category, image', () => {
    assert.deepEqual(buildSearchDocument('article', article, 'en'), {
      id: 'article-abc123-en',
      type: 'article',
      documentId: 'abc123',
      locale: 'en',
      title: 'Hello world',
      excerpt: 'A short intro',
      body: 'The full body of the article',
      url: '/articles/hello-world',
      category: 'news',
      categoryName: 'News',
      publishedAt: '2026-11-02T10:00:00.000Z',
      image: { url: '/uploads/cover.jpg', alt: 'A cover' },
    });
  });

  it('prefixes the url with the locale, except the default one', () => {
    const fr = buildSearchDocument('article', { ...article, locale: 'fr', slug: 'bonjour' }, 'en');
    assert.equal(fr?.id, 'article-abc123-fr');
    assert.equal(fr?.url, '/fr/articles/bonjour');
    assert.equal(buildSearchDocument('article', { ...article, locale: 'fr' }, 'fr')?.url, '/articles/hello-world');
  });

  it('excludes drafts and entries it cannot link to', () => {
    assert.equal(buildSearchDocument('article', { ...article, publishedAt: null }, 'en'), null);
    assert.equal(buildSearchDocument('article', { ...article, publishedAt: undefined }, 'en'), null);
    assert.equal(buildSearchDocument('article', { ...article, slug: '' }, 'en'), null);
    assert.equal(buildSearchDocument('article', { ...article, documentId: undefined }, 'en'), null);
    assert.equal(buildSearchDocument('article', { ...article, locale: undefined }, 'en'), null);
    assert.equal(buildSearchDocument('article', null, 'en'), null);
  });

  it('falls back to the SEO description and share image', () => {
    const doc = buildSearchDocument(
      'article',
      { ...article, excerpt: null, coverImage: null, metadata: { metaDescription: 'SEO description', shareImage: { url: 'https://cdn/x.png' } } },
      'en',
    );
    assert.equal(doc?.excerpt, 'SEO description');
    assert.deepEqual(doc?.image, { url: 'https://cdn/x.png', alt: null });
  });

  it("keeps the image's focal point for the result's cropped thumbnail", () => {
    const withFocal = (focalPoint: unknown) =>
      buildSearchDocument('article', { ...article, coverImage: { url: '/uploads/cover.jpg', alternativeText: null, focalPoint } }, 'en')?.image;
    assert.deepEqual(withFocal({ x: 30, y: 60 }), { url: '/uploads/cover.jpg', alt: null, focalPoint: { x: 30, y: 60 } });
    assert.deepEqual(withFocal(null), { url: '/uploads/cover.jpg', alt: null });
    assert.deepEqual(withFocal({ x: 130, y: 60 }), { url: '/uploads/cover.jpg', alt: null });
  });

  it('maps an event: description and location as body, /events url', () => {
    const doc = buildSearchDocument(
      'event',
      { ...article, slug: 'launch', content: undefined, description: tiptap('Join us'), location: 'Paris' },
      'en',
    );
    assert.equal(doc?.id, 'event-abc123-en');
    assert.equal(doc?.url, '/events/launch');
    assert.equal(doc?.body, 'Paris Join us');
  });

  it('maps a page: SEO title, sections text, home page url', () => {
    const page = {
      documentId: 'p1',
      locale: 'fr',
      slug: '',
      shortName: 'Accueil',
      publishedAt: '2026-10-01T00:00:00.000Z',
      metadata: { metaTitle: 'Bienvenue', metaDescription: 'La page d’accueil' },
      contentSections: [
        { __component: 'sections.hero', title: 'Construire', description: 'Vite', picture: { url: '/uploads/hero.png', mime: 'image/png' } },
        { __component: 'sections.rich-text', content: tiptap('Texte long') },
      ],
    };
    const doc = buildSearchDocument('page', page, 'en');
    assert.equal(doc?.id, 'page-p1-fr');
    assert.equal(doc?.title, 'Bienvenue');
    assert.equal(doc?.excerpt, 'La page d’accueil');
    assert.equal(doc?.body, 'Construire Vite Texte long');
    assert.equal(doc?.url, '/fr');
    assert.equal(doc?.category, null);
    assert.deepEqual(doc?.image, { url: '/uploads/hero.png', alt: null });
    assert.equal(buildSearchDocument('page', { ...page, locale: 'en', slug: 'about' }, 'en')?.url, '/about');
    // No metadata: the short name, then the hero's title.
    assert.equal(buildSearchDocument('page', { ...page, metadata: null }, 'en')?.title, 'Accueil');
  });
});

describe('searchSettings', () => {
  const env = (values: Record<string, string>) => (key: string, fallback?: string) => values[key] ?? fallback;

  it('reads host, key and index, with local defaults outside production', () => {
    assert.deepEqual(searchSettings(env({})), { host: 'http://127.0.0.1:7700', apiKey: undefined, index: 'content' });
    assert.deepEqual(searchSettings(env({ MEILISEARCH_HOST: 'http://meili:7700/', MEILISEARCH_ADMIN_KEY: 'k', MEILISEARCH_INDEX: 'site' })), {
      host: 'http://meili:7700',
      apiKey: 'k',
      index: 'site',
    });
  });

  it('fails loudly in production without host or key', () => {
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      assert.throws(() => searchSettings(env({})), /MEILISEARCH_HOST and MEILISEARCH_ADMIN_KEY are not set/);
      assert.throws(() => searchSettings(env({ MEILISEARCH_HOST: 'http://m' })), /MEILISEARCH_ADMIN_KEY is not set/);
      assert.doesNotThrow(() => searchSettings(env({ MEILISEARCH_HOST: 'http://m', MEILISEARCH_ADMIN_KEY: 'k' })));
    } finally {
      process.env.NODE_ENV = before;
    }
  });
});
