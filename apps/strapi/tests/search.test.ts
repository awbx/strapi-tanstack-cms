/**
 * Site search sync against a real Meilisearch: the plugin's Document Service
 * middleware indexes on publish, removes on unpublish and delete, one
 * document per locale, never drafts; the full reindex and the empty-index
 * check; and an edit still saves while Meilisearch is down.
 *
 * Meilisearch: MEILISEARCH_TEST_HOST (+ MEILISEARCH_TEST_KEY) when set,
 * otherwise a throwaway container (Docker, the image docker-compose.yml
 * pins). Without either the suite is skipped.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

import { startStrapi } from './harness.ts';

// Keep in step with the meilisearch service in docker-compose.yml.
const IMAGE = 'getmeili/meilisearch:v1.60.1@sha256:886ac790377daf1aa13a837c59591bd763c3d4917c22e098fa86d684dfdba9e3';
const MASTER_KEY = 'search-test-master-key-0123456789';

interface Meili {
  host: string;
  key: string | undefined;
  stop: () => void;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForHealth(host: string) {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${host}/health`)).ok) return;
    } catch {
      // starting
    }
    await sleep(100);
  }
  throw new Error(`Meilisearch at ${host} did not start`);
}

async function startMeilisearch(): Promise<Meili | null> {
  if (process.env.MEILISEARCH_TEST_HOST) {
    return { host: process.env.MEILISEARCH_TEST_HOST.replace(/\/+$/, ''), key: process.env.MEILISEARCH_TEST_KEY, stop: () => {} };
  }
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore' });
  } catch {
    return null;
  }
  const name = `cms-search-test-${randomUUID().slice(0, 8)}`;
  execFileSync('docker', [
    'run', '-d', '--rm', '--name', name, '-p', '127.0.0.1::7700',
    '-e', `MEILI_MASTER_KEY=${MASTER_KEY}`, '-e', 'MEILI_NO_ANALYTICS=true', '-e', 'MEILI_ENV=development',
    IMAGE,
  ], { stdio: 'ignore' });
  const stop = () => execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
  try {
    const port = execFileSync('docker', ['port', name, '7700/tcp'], { encoding: 'utf8' }).trim().split('\n')[0]!.split(':').pop();
    const host = `http://127.0.0.1:${port}`;
    await waitForHealth(host);
    return { host, key: MASTER_KEY, stop };
  } catch (error) {
    stop();
    throw error;
  }
}

const meili = await startMeilisearch();
const INDEX = `search-test-${randomUUID().slice(0, 8)}`;

let app: Awaited<ReturnType<typeof startStrapi>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let sync: any;

async function meiliGet(path: string) {
  const res = await fetch(`${meili!.host}${path}`, { headers: meili!.key ? { authorization: `Bearer ${meili!.key}` } : {} });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
}

/** The index document `id`, once Meilisearch has processed its tasks. */
async function documentOf(id: string) {
  // Tasks are processed in order: wait for the queue to drain, then read.
  for (let i = 0; i < 200; i++) {
    const { body } = await meiliGet(`/tasks?indexUids=${INDEX}&statuses=enqueued,processing&limit=1`);
    if (!body?.results?.length) break;
    await sleep(50);
  }
  const res = await meiliGet(`/indexes/${INDEX}/documents/${encodeURIComponent(id)}`);
  return res.status === 200 ? res.body : null;
}

const tiptap = (text: string) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

describe('site search sync', { skip: meili ? false : 'no Meilisearch: set MEILISEARCH_TEST_HOST or start Docker' }, () => {
  before(async () => {
    app = await startStrapi({
      env: {
        SEARCH_TESTS: '1',
        SEARCH_SKIP_BOOT_CHECK: 'true',
        MEILISEARCH_HOST: meili!.host,
        MEILISEARCH_ADMIN_KEY: meili!.key ?? '',
        MEILISEARCH_INDEX: INDEX,
      },
    });
    sync = app.requireDist('src/search/sync.js');
    await app.strapi.db.query('plugin::i18n.locale').create({ data: { code: 'fr', name: 'French (fr)' } });
    // An empty index with its settings, and the three types synced.
    await sync.reindexSearch(app.strapi);
  });

  after(async () => {
    await app?.stop();
    meili?.stop();
  });

  const articles = () => app.strapi.documents('api::article.article');

  it('applies the index settings', async () => {
    const { body } = await meiliGet(`/indexes/${INDEX}/settings`);
    assert.deepEqual(body.searchableAttributes, ['title', 'excerpt', 'body']);
    assert.deepEqual([...body.filterableAttributes].sort(), ['category', 'locale', 'type']);
    assert.deepEqual(body.sortableAttributes, ['publishedAt']);
    assert.equal(body.typoTolerance.enabled, true);
    assert.ok(body.stopWords.includes('the') && body.stopWords.includes('les'));
  });

  it('indexes on publish, one document per locale, never drafts, removes on unpublish and delete', async () => {
    const created = await articles().create({
      locale: 'en',
      status: 'draft',
      data: { title: 'Solar panels guide', slug: 'solar-panels', excerpt: 'All about panels', content: tiptap('Photovoltaic cells explained') },
    });
    const id = created.documentId;
    assert.equal(await documentOf(`article-${id}-en`), null, 'a draft is not indexed');

    await articles().publish({ documentId: id, locale: 'en' });
    const en = await documentOf(`article-${id}-en`);
    assert.equal(en?.title, 'Solar panels guide');
    assert.equal(en?.url, '/articles/solar-panels');
    assert.equal(en?.locale, 'en');
    assert.equal(en?.body, 'Photovoltaic cells explained');

    // A French draft: still only English in the index.
    await articles().update({ documentId: id, locale: 'fr', data: { title: 'Guide des panneaux solaires', slug: 'solar-panels' } });
    assert.equal(await documentOf(`article-${id}-fr`), null);

    await articles().publish({ documentId: id, locale: 'fr' });
    const fr = await documentOf(`article-${id}-fr`);
    assert.equal(fr?.title, 'Guide des panneaux solaires');
    assert.equal(fr?.url, '/fr/articles/solar-panels');

    // An edit to the draft does not change the published document.
    await articles().update({ documentId: id, locale: 'en', data: { title: 'Draft title' } });
    assert.equal((await documentOf(`article-${id}-en`))?.title, 'Solar panels guide');

    await articles().unpublish({ documentId: id, locale: 'fr' });
    assert.equal(await documentOf(`article-${id}-fr`), null, 'unpublished locale removed');
    assert.equal((await documentOf(`article-${id}-en`))?.title, 'Solar panels guide', 'the other locale stays');

    await articles().delete({ documentId: id, locale: '*' });
    assert.equal(await documentOf(`article-${id}-en`), null, 'deleted document removed');
  });

  it("indexes a page's sections and a hit is searchable", async () => {
    const page = await app.strapi.documents('api::page.page').create({
      locale: 'en',
      status: 'published',
      data: {
        slug: 'pricing-plans',
        shortName: 'Pricing',
        metadata: { metaTitle: 'Our pricing', metaDescription: 'Plans for every team' },
        contentSections: [
          { __component: 'sections.hero', title: 'Simple plans', description: 'No surprises' },
          { __component: 'sections.pricing', title: 'Choose', plans: [{ name: 'Enterprise', description: 'Dedicated support', features: [{ name: 'Single sign-on' }] }] },
        ],
      },
    });
    const doc = await documentOf(`page-${page.documentId}-en`);
    assert.equal(doc?.title, 'Our pricing');
    assert.equal(doc?.url, '/pricing-plans');
    assert.match(doc?.body ?? '', /Simple plans No surprises Choose Enterprise Dedicated support Single sign-on/);

    const res = await fetch(`${meili!.host}/indexes/${INDEX}/search`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(meili!.key && { authorization: `Bearer ${meili!.key}` }) },
      body: JSON.stringify({ q: 'singel sign', filter: 'locale = en' }),
    });
    const hits = (await res.json()).hits.map((h: { id: string }) => h.id);
    assert.ok(hits.includes(`page-${page.documentId}-en`), 'found with a typo');
  });

  it('rebuilds an empty index (a lost Meilisearch volume) from what is published', async () => {
    await articles().create({ locale: 'en', status: 'published', data: { title: 'Wind turbines', slug: 'wind' } });
    const deleted = await fetch(`${meili!.host}/indexes/${INDEX}`, { method: 'DELETE', headers: meili!.key ? { authorization: `Bearer ${meili!.key}` } : {} });
    assert.equal(deleted.status, 202);
    await documentOf('none');
    assert.equal(await sync.ensureSearchIndex(app.strapi), true);
    const { body } = await meiliGet(`/indexes/${INDEX}/stats`);
    assert.equal(body.numberOfDocuments, 2);
    // Not empty: nothing to do.
    assert.equal(await sync.ensureSearchIndex(app.strapi), false);
  });

  it('keeps saving edits while Meilisearch is unreachable', async () => {
    // The plugin reads its host from its store (config values are copied there at boot).
    const store = app.strapi.plugin('meilisearch').service('store');
    const { host } = await store.getCredentials();
    await store.setHost('http://127.0.0.1:9');
    let documentId: string;
    try {
      const created = await articles().create({ locale: 'en', status: 'published', data: { title: 'Offline', slug: 'offline' } });
      documentId = created.documentId;
      assert.equal((await articles().findOne({ documentId, status: 'published' }))?.title, 'Offline');
    } finally {
      await store.setHost(host);
    }
    assert.equal(await documentOf(`article-${documentId}-en`), null, 'not indexed while down');
    // Back up: a reindex catches up.
    await sync.reindexSearch(app.strapi);
    assert.equal((await documentOf(`article-${documentId}-en`))?.title, 'Offline');

    const dead = { host: 'http://127.0.0.1:9', apiKey: undefined, index: INDEX };
    await assert.rejects(sync.indexedDocumentCount(dead), sync.MeilisearchError);
  });

  it("indexes a shared section's text with the pages that place it, and re-indexes them when it is published", async () => {
    const shared = app.strapi.documents('api::shared-section.shared-section');
    const cta = await shared.create({
      locale: 'en',
      status: 'published',
      data: { name: 'Editors only name', sections: [{ __component: 'sections.bottom-actions', title: 'Ready when your team is' }] },
    });
    const page = await app.strapi.documents('api::page.page').create({
      locale: 'en',
      status: 'published',
      data: {
        slug: 'with-cta',
        metadata: { metaTitle: 'With a CTA', metaDescription: 'A page' },
        contentSections: [
          { __component: 'sections.hero', title: 'Hello' },
          { __component: 'sections.shared-section', sharedSection: cta.documentId },
        ],
      },
    });
    const id = `page-${page.documentId}-en`;
    assert.equal((await documentOf(id))?.body, 'Hello Ready when your team is');

    await shared.update({ documentId: cta.documentId, locale: 'en', data: { sections: [{ __component: 'sections.bottom-actions', title: 'Start your trial today' }] } });
    assert.equal((await documentOf(id))?.body, 'Hello Ready when your team is', 'a draft changes nothing');
    await shared.publish({ documentId: cta.documentId, locale: 'en' });
    assert.equal((await documentOf(id))?.body, 'Hello Start your trial today');
  });
});
