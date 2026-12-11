/**
 * Tags and authors: the content types and their relations on article (per
 * language), public reads, the old free-text `author` kept out of the API,
 * and its boot-time move to Author entries (src/utils/authors.ts).
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { migrateArticleAuthors, slugify } from '../src/utils/authors.ts';
import { client, startStrapi } from './harness.ts';

const ARTICLE = 'api::article.article';
const AUTHOR = 'api::author.author';
const TAG = 'api::tag.tag';

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const docs = (uid: string): any => app.strapi.documents(uid);

before(async () => {
  app = await startStrapi();
  api = client(app.url);
  await app.strapi.db.query('plugin::i18n.locale').create({ data: { code: 'fr', name: 'French (fr)' } });
  // What the seed grants every end-user role (bootstrap's ensureContentPermissions).
  await app.requireDist('src/bootstrap.js').ensureContentPermissions();
});

after(async () => {
  await app?.stop();
});

describe('tags and authors on articles', () => {
  it('link each language version to the tag and author versions in that language', async () => {
    const tag = await docs(TAG).create({ locale: 'en', data: { name: 'Planning', slug: 'planning', description: 'Roadmaps' } });
    await docs(TAG).update({ documentId: tag.documentId, locale: 'fr', data: { name: 'Planification', slug: 'planification' } });
    const author = await docs(AUTHOR).create({ locale: 'en', data: { name: 'Ada Lovelace', slug: 'ada-lovelace', role: 'Engineer', socialLinks: [{ text: 'Site', url: 'https://example.com' }] } });
    await docs(AUTHOR).update({ documentId: author.documentId, locale: 'fr', data: { name: 'Ada Lovelace', slug: 'ada-lovelace', role: 'Ingénieure' } });

    const article = await docs(ARTICLE).create({
      locale: 'en',
      status: 'published',
      data: { title: 'Plans', slug: 'plans', authors: [author.documentId], tags: [tag.documentId] },
    });
    await docs(ARTICLE).update({ documentId: article.documentId, locale: 'fr', data: { title: 'Plans FR', slug: 'plans-fr', authors: [author.documentId], tags: [tag.documentId] } });
    await docs(ARTICLE).publish({ documentId: article.documentId, locale: 'fr' });

    const fr = await api.get('/api/articles?locale=fr&filters[tags][slug][$eq]=planification&populate[authors][fields][0]=name&populate[authors][fields][1]=role&populate[tags][fields][0]=name');
    assert.equal(fr.status, 200);
    assert.deepEqual(fr.body.data.map((a: { slug: string }) => a.slug), ['plans-fr']);
    assert.deepEqual(fr.body.data[0].tags.map((t: { name: string }) => t.name), ['Planification']);
    assert.equal(fr.body.data[0].authors[0].role, 'Ingénieure');

    const byAuthor = await api.get('/api/articles?locale=en&filters[authors][slug][$eq]=ada-lovelace');
    assert.deepEqual(byAuthor.body.data.map((a: { slug: string }) => a.slug), ['plans']);
  });

  it('are public reads, and the old author field is not in the API', async () => {
    const tags = await api.get('/api/tags?locale=fr&filters[slug][$eq]=planification');
    assert.equal(tags.status, 200);
    assert.equal(tags.body.data[0].name, 'Planification');
    const authors = await api.get('/api/authors?filters[slug][$eq]=ada-lovelace&populate=socialLinks');
    assert.equal(authors.status, 200);
    assert.equal(authors.body.data[0].socialLinks[0].url, 'https://example.com');

    await docs(ARTICLE).create({ locale: 'en', status: 'published', data: { title: 'Legacy', slug: 'legacy-api', author: 'Someone' } });
    const article = await api.get('/api/articles?filters[slug][$eq]=legacy-api');
    assert.equal(article.status, 200);
    assert.equal('author' in article.body.data[0], false);
    // The sitemap's query: only tags with a published article (a draft-only one is left out).
    const draftOnly = await docs(TAG).create({ locale: 'en', data: { name: 'Draft only', slug: 'draft-only' } });
    await docs(ARTICLE).create({ locale: 'en', data: { title: 'Draft', slug: 'draft-tagged', tags: [draftOnly.documentId] } });
    const listed = await api.get('/api/tags?locale=en&fields[0]=slug&filters[articles][publishedAt][$notNull]=true');
    assert.equal(listed.status, 200);
    assert.deepEqual(listed.body.data.map((t: { slug: string }) => t.slug), ['planning']);
    // Not writable through the API either: create is not granted, and the field is private.
    const write = await api.post('/api/tags', { data: { name: 'Spam', slug: 'spam' } });
    assert.equal(write.status, 403);
  });
});

describe('moving the old author field', () => {
  it('makes a slug from a name', () => {
    assert.equal(slugify("Zoë O'Brien"), 'zoe-o-brien');
    assert.equal(slugify('  '), 'author');
  });

  it('creates one author per name, links every version in its language, clears the string, and runs once', async () => {
    // Rows as a database from before the switch holds them (drafts, published, two languages).
    await app.strapi.db.query(ARTICLE).updateMany({ where: {}, data: { author: null } });
    const a = await docs(ARTICLE).create({ locale: 'en', status: 'published', data: { title: 'A', slug: 'old-a', author: 'Grace Hopper' } });
    await docs(ARTICLE).update({ documentId: a.documentId, locale: 'fr', data: { title: 'A fr', slug: 'old-a-fr', author: 'Grace Hopper' } });
    await docs(ARTICLE).publish({ documentId: a.documentId, locale: 'fr' });
    const b = await docs(ARTICLE).create({ locale: 'en', data: { title: 'B', slug: 'old-b', author: ' grace hopper ' } });
    // An author an editor already created is reused (case-insensitive name).
    const ada = await app.strapi.db.query(AUTHOR).findOne({ where: { slug: 'ada-lovelace', locale: 'en' } });
    const c = await docs(ARTICLE).create({ locale: 'en', data: { title: 'C', slug: 'old-c', author: 'ADA LOVELACE' } });
    // An article that already has authors keeps them.
    const d = await docs(ARTICLE).create({ locale: 'en', data: { title: 'D', slug: 'old-d', author: 'Someone Else', authors: [ada.documentId] } });

    const first = await migrateArticleAuthors(app.strapi);
    assert.deepEqual(first, { authors: 1, articles: 6 }, 'Grace Hopper created; A en and fr (draft and published), B and C linked; D kept');

    const grace = await app.strapi.db.query(AUTHOR).findMany({ where: { name: 'Grace Hopper' } });
    assert.deepEqual(grace.map((g: { locale: string }) => g.locale).sort(), ['en', 'fr'], 'one document, a version per language used');
    assert.equal(grace[0].slug, 'grace-hopper');

    const rows = await app.strapi.db.query(ARTICLE).findMany({
      where: { documentId: { $in: [a.documentId, b.documentId, c.documentId, d.documentId] } },
      populate: { authors: { select: ['name', 'locale'] } },
    });
    for (const row of rows) {
      assert.equal(row.author, null, `${row.slug}: string cleared`);
      assert.equal(row.authors.length, 1, row.slug);
      assert.equal(row.authors[0].locale, row.locale, `${row.slug}: linked in its language`);
    }
    const name = (slug: string) => rows.find((row: { slug: string }) => row.slug === slug).authors[0].name;
    assert.equal(name('old-a'), 'Grace Hopper');
    assert.equal(name('old-a-fr'), 'Grace Hopper');
    assert.equal(name('old-b'), 'Grace Hopper');
    assert.equal(name('old-c'), 'Ada Lovelace');
    assert.equal(name('old-d'), 'Ada Lovelace');
    assert.equal(await app.strapi.db.query(AUTHOR).count({ where: { name: 'Someone Else' } }), 0);

    // Published versions show it through the API.
    const published = await api.get('/api/articles?locale=fr&filters[slug][$eq]=old-a-fr&populate=authors');
    assert.equal(published.body.data[0].authors[0].name, 'Grace Hopper');

    assert.deepEqual(await migrateArticleAuthors(app.strapi), { authors: 0, articles: 0 }, 'idempotent');
    // Removing an article's authors afterwards is not undone at the next boot.
    await docs(ARTICLE).update({ documentId: b.documentId, locale: 'en', data: { authors: [] } });
    assert.deepEqual(await migrateArticleAuthors(app.strapi), { authors: 0, articles: 0 });
  });
});
