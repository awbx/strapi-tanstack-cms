/**
 * Related articles: GET /api/articles/:slug/related (curated picks, then the
 * same category's newest, then the newest), its limit, locales, drafts and
 * 404s, and the at-most-three rule on the editor's picks.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { client, startStrapi } from './harness.ts';

const UID = 'api::article.article';

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let docs: any;

const ids: Record<string, string> = {};
const categories: Record<string, string> = {};

/** publishedAt is set when publishing: a pause keeps "newest first" unambiguous. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 15));

async function createArticle(
  slug: string,
  { category, related = [], status = 'published' }: { category?: string; related?: string[]; status?: 'draft' | 'published' } = {},
) {
  await tick();
  const created = await docs.create({
    locale: 'en',
    status,
    data: {
      title: `Title ${slug}`,
      slug,
      excerpt: `About ${slug}`,
      content: null,
      readingTime: 4,
      category: category ? categories[category] : null,
      relatedArticles: related.map((s) => ids[s]),
    },
  });
  ids[slug] = created.documentId;
  return created.documentId as string;
}

/** A French version, published. */
async function translate(slug: string, frSlug: string, { category, related = [] }: { category?: string; related?: string[] } = {}) {
  await tick();
  await docs.update({
    documentId: ids[slug],
    locale: 'fr',
    data: {
      title: `Titre ${frSlug}`,
      slug: frSlug,
      category: category ? categories[category] : null,
      relatedArticles: related.map((s) => ids[s]),
    },
  });
  await docs.publish({ documentId: ids[slug], locale: 'fr' });
}

const related = async (slug: string, query = '') => {
  const res = await api.get(`/api/articles/${encodeURIComponent(slug)}/related${query}`);
  return { ...res, slugs: Array.isArray(res.body?.data) ? res.body.data.map((a: { slug: string }) => a.slug) : undefined };
};

before(async () => {
  app = await startStrapi();
  api = client(app.url);
  docs = app.strapi.documents(UID);

  await app.strapi.db.query('plugin::i18n.locale').create({ data: { code: 'fr', name: 'French (fr)' } });
  // Public like the other article reads, and categories, authors and tags
  // readable (the seed grants them to every role): the answer is sanitized
  // like core reads, so a relation the role cannot read is left out.
  const role = await app.strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'public' } });
  for (const action of [`${UID}.related`, 'api::category.category.find', 'api::author.author.find', 'api::tag.tag.find']) {
    await app.strapi.db.query('plugin::users-permissions.permission').create({ data: { action, role: role.id } });
  }

  for (const slug of ['tech', 'biz', 'life']) {
    const category = await app.strapi.documents('api::category.category').create({ locale: 'en', data: { name: slug.toUpperCase(), slug } });
    await app.strapi.documents('api::category.category').update({ documentId: category.documentId, locale: 'fr', data: { name: `${slug} fr`, slug } });
    categories[slug] = category.documentId;
  }

  // Oldest first.
  await createArticle('biz-old', { category: 'biz' });
  await createArticle('tech-old', { category: 'tech' });
  await createArticle('life-1', { category: 'life' });
  await createArticle('tech-mid', { category: 'tech' });
  await createArticle('biz-new', { category: 'biz' });
  await createArticle('tech-new', { category: 'tech' });
  await createArticle('uncategorized', {});
  await createArticle('tech-draft', { category: 'tech', status: 'draft' });
  // Picks: a business article and an older tech one (also the category's), in this order.
  await createArticle('main', { category: 'tech', related: ['biz-old', 'tech-old'] });
  await createArticle('picks-draft', { category: 'life', related: ['tech-draft', 'main'] });
  await createArticle('picks-self', { category: 'life', related: ['life-1'] });
  await docs.update({ documentId: ids['picks-self'], locale: 'en', data: { relatedArticles: [ids['picks-self'], ids['life-1']] } });
  await docs.publish({ documentId: ids['picks-self'], locale: 'en' });
  await createArticle('newest', { category: 'life' });

  await translate('tech-old', 'tech-ancien', { category: 'tech' });
  await translate('biz-new', 'biz-nouveau', { category: 'biz' });
  await translate('main', 'principal', { category: 'tech' });
});

after(async () => {
  await app?.stop();
});

describe('GET /api/articles/:slug/related', () => {
  it('starts with the editor’s picks in their order, then the category’s newest, then the newest', async () => {
    const res = await related('main', '?limit=6');
    assert.equal(res.status, 200);
    // Picks (biz-old, tech-old), same category newest first without tech-old
    // again (tech-new, tech-mid), then the newest overall.
    assert.deepEqual(res.slugs, ['biz-old', 'tech-old', 'tech-new', 'tech-mid', 'newest', 'picks-self']);
  });

  it('fills from the same category when nothing is picked, then from the newest', async () => {
    assert.deepEqual((await related('tech-mid')).slugs, ['main', 'tech-new', 'tech-old']);
    assert.deepEqual((await related('biz-new')).slugs, ['biz-old', 'newest', 'picks-self']);
  });

  it('uses the newest articles for an article without a category', async () => {
    assert.deepEqual((await related('uncategorized')).slugs, ['newest', 'picks-self', 'picks-draft']);
  });

  it('never returns the article itself, even when it is picked', async () => {
    const { slugs } = await related('picks-self', '?limit=6');
    assert.equal(slugs[0], 'life-1');
    assert.ok(!slugs.includes('picks-self'));
    assert.equal(new Set(slugs).size, slugs.length);
  });

  it('leaves drafts out: unpublished picks and unpublished articles', async () => {
    const { slugs } = await related('picks-draft', '?limit=6');
    assert.equal(slugs[0], 'main');
    assert.ok(!slugs.includes('tech-draft'));
    const all = await related('tech-new', '?limit=6');
    assert.ok(!all.slugs.includes('tech-draft'));
  });

  it('answers 3 by default, `limit` from 1 to 6, 400 outside', async () => {
    assert.equal((await related('main')).slugs.length, 3);
    assert.deepEqual((await related('main', '?limit=1')).slugs, ['biz-old']);
    assert.equal((await related('main', '?limit=6')).slugs.length, 6);
    for (const limit of ['0', '7', '2.5', 'many']) {
      const res = await related('main', `?limit=${limit}`);
      assert.equal(res.status, 400, `limit=${limit}`);
      assert.equal(res.body.error.name, 'ValidationError');
    }
  });

  it('stays in the locale: French versions only, picks of that version only', async () => {
    const res = await related('principal', '?locale=fr&limit=6');
    assert.equal(res.status, 200);
    // No picks in French (the English ones are the English version's): the
    // category's (tech-ancien), then the newest French one.
    assert.deepEqual(res.slugs, ['tech-ancien', 'biz-nouveau']);
    assert.ok(res.body.data.every((a: { locale: string }) => a.locale === 'fr'));
  });

  it('is 404 when the article has no published version in the locale', async () => {
    assert.equal((await related('nope')).status, 404);
    assert.equal((await related('tech-draft')).status, 404);
    assert.equal((await related('tech-mid', '?locale=fr')).status, 404);
    assert.equal((await related('principal')).status, 404, 'a French slug in English');
  });

  it('answers cards: the list’s fields, cover, category, authors and tags, nothing else', async () => {
    const [card] = (await related('main', '?limit=1')).body.data;
    assert.deepEqual(Object.keys(card).sort(), [
      'authors', 'category', 'coverImage', 'documentId', 'excerpt', 'id', 'locale', 'publishedAt', 'readingTime', 'slug', 'tags', 'title',
    ]);
    assert.deepEqual(card.authors, []);
    assert.deepEqual(card.tags, []);
    assert.equal(card.coverImage, null);
    assert.deepEqual({ name: card.category.name, slug: card.category.slug }, { name: 'BIZ', slug: 'biz' });
  });

  it('keeps a pick when the picked article is published again', async () => {
    await docs.update({ documentId: ids['biz-old'], locale: 'en', data: { excerpt: 'Changed' } });
    await docs.publish({ documentId: ids['biz-old'], locale: 'en' });
    assert.deepEqual((await related('main', '?limit=2')).slugs, ['biz-old', 'tech-old']);
  });

  it('after the picks, takes the articles that share a tag, before the category’s', async () => {
    const tag = await app.strapi.documents('api::tag.tag').create({ locale: 'en', data: { name: 'Shared', slug: 'shared' } });
    const author = await app.strapi.documents('api::author.author').create({ locale: 'en', data: { name: 'Ada', slug: 'ada' } });
    for (const slug of ['life-1', 'biz-new']) {
      await docs.update({ documentId: ids[slug], locale: 'en', data: { tags: [tag.documentId], authors: [author.documentId] } });
      await docs.publish({ documentId: ids[slug], locale: 'en' });
    }
    const res = await related('life-1', '?limit=2');
    // biz-new shares the tag (another category); then the life category's newest.
    assert.deepEqual(res.slugs, ['biz-new', 'newest']);
    assert.deepEqual(res.body.data[0].tags.map((t: { slug: string }) => t.slug), ['shared']);
    assert.deepEqual(res.body.data[0].authors.map((a: { name: string; slug: string; avatar: unknown }) => [a.name, a.slug, a.avatar]), [['Ada', 'ada', null]]);
  });
});

describe('at most three related articles', () => {
  const picks = () => ['biz-old', 'tech-old', 'life-1', 'tech-mid'].map((s) => ids[s]);

  it('refuses a fourth on update, with a message on the field, and changes nothing', async () => {
    await assert.rejects(
      docs.update({ documentId: ids.main, locale: 'en', data: { relatedArticles: picks() } }),
      (error: { name: string; message: string; details: { errors: Array<{ path: string[] }> } }) => {
        assert.equal(error.name, 'ValidationError');
        assert.match(error.message, /at most 3 related articles \(this one has 4\)/);
        assert.deepEqual(error.details.errors[0].path, ['relatedArticles']);
        return true;
      },
    );
    const draft = await docs.findOne({ documentId: ids.main, locale: 'en', status: 'draft', populate: { relatedArticles: { fields: ['slug'] } } });
    assert.deepEqual(draft.relatedArticles.map((a: { slug: string }) => a.slug), ['biz-old', 'tech-old']);
  });

  it('counts connect on top of the current picks', async () => {
    await assert.rejects(
      docs.update({ documentId: ids.main, locale: 'en', data: { relatedArticles: { connect: [ids['life-1'], ids['tech-mid']] } } }),
      /at most 3/,
    );
    await docs.update({ documentId: ids.main, locale: 'en', data: { relatedArticles: { connect: [ids['life-1']] } } });
  });

  it('refuses four on create, and creates nothing', async () => {
    await assert.rejects(docs.create({ locale: 'en', data: { title: 'Too many', slug: 'too-many', relatedArticles: picks() } }), /at most 3/);
    assert.equal(await app.strapi.db.query(UID).count({ where: { slug: 'too-many' } }), 0);
  });

  it('shows the hint under the field in the admin', async () => {
    const contentTypes = app.strapi.plugin('content-manager').service('content-types');
    const configuration = await contentTypes.findConfiguration(contentTypes.findContentType(UID));
    assert.equal(configuration.metadatas.relatedArticles.edit.description, 'Up to 3; the rest is filled automatically.');
  });
});
