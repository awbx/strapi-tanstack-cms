/**
 * Shared sections (src/utils/shared-sections.ts): a page places one with the
 * `sections.shared-section` component; it is read with the page, in its
 * locale and status; it cannot hold itself; publishing it purges the client
 * with the pages that use it, and puts back the links Strapi drops on
 * unpublish; the admin lists where it is used.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';

import { startStrapi } from './harness.ts';

const SECRET = 'test-revalidate-secret';
const SHARED = 'api::shared-section.shared-section';
const PAGE = 'api::page.page';

let app: Awaited<ReturnType<typeof startStrapi>>;
let clientServer: http.Server;
let purges: Array<{ uid?: string; action?: string; referencedBy?: Array<{ uid: string; documentId: string; locale: string }> }> = [];

const metadata = { metaTitle: 'Title', metaDescription: 'Description' };
const cta = (title: string) => [{ __component: 'sections.bottom-actions', title }];
const placed = (documentId: string) => ({ __component: 'sections.shared-section', sharedSection: documentId });

// The page's populate, as the client's pagePopulate has it for this component.
const populate = {
  contentSections: {
    on: {
      'sections.rich-text': { populate: '*' },
      'sections.shared-section': { populate: { sharedSection: { populate: { sections: { on: { 'sections.bottom-actions': { populate: '*' } } } } } } },
    },
  },
};

before(async () => {
  clientServer = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    purges.push(raw ? JSON.parse(raw) : {});
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"purged":true}');
  });
  await new Promise<void>((resolve) => clientServer.listen(0, '127.0.0.1', resolve));
  const { port } = clientServer.address() as AddressInfo;
  app = await startStrapi({ env: { CLIENT_REVALIDATE_URL: `http://127.0.0.1:${port}/api/revalidate`, REVALIDATE_SECRET: SECRET } });
  await app.strapi.db.query('plugin::i18n.locale').create({ data: { code: 'fr', name: 'French (fr)' } });
});

after(async () => {
  await app?.stop();
  await new Promise<void>((resolve) => clientServer.close(() => resolve()));
});

beforeEach(() => {
  purges = [];
});

const shared = () => app.strapi.documents(SHARED);
const pages = () => app.strapi.documents(PAGE);

/** The titles of the shared sections a page shows, in a locale and status (null: nothing there). */
async function shownOn(documentId: string, locale: string, status: 'published' | 'draft') {
  const page = await pages().findOne({ documentId, locale, status, populate });
  return (page?.contentSections ?? [])
    .filter((section: { __component: string }) => section.__component === 'sections.shared-section')
    .map((section: { sharedSection: { sections: Array<{ title: string }> } | null }) => section.sharedSection?.sections[0]?.title ?? null);
}

async function sharedCta(name: string) {
  const created = await shared().create({ locale: 'en', status: 'published', data: { name, sections: cta(`${name} EN`) } });
  await shared().update({ documentId: created.documentId, locale: 'fr', data: { name, sections: cta(`${name} FR`) } });
  await shared().publish({ documentId: created.documentId, locale: 'fr' });
  return created.documentId;
}

async function pageWith(slug: string, sections: unknown[], locales = ['en', 'fr']) {
  const page = await pages().create({ locale: locales[0], status: 'published', data: { slug, metadata, contentSections: sections } });
  for (const locale of locales.slice(1)) {
    await pages().update({ documentId: page.documentId, locale, data: { slug, metadata, contentSections: sections } });
    await pages().publish({ documentId: page.documentId, locale });
  }
  return page.documentId;
}

describe('schema', () => {
  it('a shared section takes the sections a page takes, but not itself', () => {
    const pageZone: string[] = app.strapi.contentType(PAGE).attributes.contentSections.components;
    const sharedZone: string[] = app.strapi.contentType(SHARED).attributes.sections.components;
    assert.ok(pageZone.includes('sections.shared-section'));
    assert.deepEqual([...sharedZone].sort(), pageZone.filter((uid) => uid !== 'sections.shared-section').sort());
  });

  it('refuses a shared section inside a shared section, through code and the Content API', async () => {
    const inner = await sharedCta('Inner');
    await assert.rejects(
      shared().create({ locale: 'en', data: { name: 'Loop', sections: [placed(inner)] } }),
      /cannot contain another shared section/,
    );
    await assert.rejects(
      shared().update({ documentId: inner, locale: 'en', data: { sections: [placed(inner)] } }),
      /cannot contain another shared section/,
    );
    const token = await app.strapi.service('admin::api-token').create({ name: 'loop', type: 'full-access', lifespan: null });
    const res = await fetch(`${app.url}/api/shared-sections`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token.accessKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ data: { name: 'Loop', sections: [placed(inner)] } }),
    });
    assert.equal(res.status, 400);
  });
});

describe('a page reads its shared sections', () => {
  it("in the page's locale and status: a draft page (preview) shows the shared section's draft", async () => {
    const ctaId = await sharedCta('Locale');
    const pageId = await pageWith('locale-page', [{ __component: 'sections.rich-text', content: null }, placed(ctaId)]);
    assert.deepEqual(await shownOn(pageId, 'en', 'published'), ['Locale EN']);
    assert.deepEqual(await shownOn(pageId, 'fr', 'published'), ['Locale FR']);

    await shared().update({ documentId: ctaId, locale: 'en', data: { sections: cta('Locale EN draft') } });
    assert.deepEqual(await shownOn(pageId, 'en', 'published'), ['Locale EN'], 'the site keeps the published version');
    assert.deepEqual(await shownOn(pageId, 'en', 'draft'), ['Locale EN draft'], 'the preview shows the draft');

    await shared().publish({ documentId: ctaId, locale: 'en' });
    assert.deepEqual(await shownOn(pageId, 'en', 'published'), ['Locale EN draft'], 'published: every page changes');
  });

  it('a locale the shared section does not have cannot place it', async () => {
    const enOnly = await shared().create({ locale: 'en', status: 'published', data: { name: 'English only', sections: cta('EN only') } });
    const pageId = await pageWith('en-only-page', [placed(enOnly.documentId)], ['en']);
    assert.deepEqual(await shownOn(pageId, 'en', 'published'), ['EN only']);
    await assert.rejects(
      pages().update({ documentId: pageId, locale: 'fr', data: { slug: 'en-only-page', metadata, contentSections: [placed(enOnly.documentId)] } }),
      /locale "fr" not found/,
    );
  });

  it('through the REST API too, for a visitor (public role)', async () => {
    const ctaId = await sharedCta('Rest');
    await pageWith('rest-page', [placed(ctaId)], ['en']);
    const role = await app.strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'public' } });
    for (const action of ['api::page.page.find', 'api::shared-section.shared-section.find']) {
      await app.strapi.db.query('plugin::users-permissions.permission').create({ data: { action, role: role.id } });
    }
    const query = 'filters[slug][$eq]=rest-page&populate[contentSections][on][sections.shared-section][populate][sharedSection][populate][sections][on][sections.bottom-actions][populate]=*';
    const res = await fetch(`${app.url}/api/pages?${query}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data[0].contentSections[0].sharedSection.sections[0].title, 'Rest EN');
  });
});

describe('publishing a shared section', () => {
  it('purges the client, with the pages that place it', async () => {
    const ctaId = await sharedCta('Purge');
    const a = await pageWith('purge-a', [placed(ctaId)]);
    const b = await pageWith('purge-b', [placed(ctaId)], ['en']);
    await pageWith('purge-c', [{ __component: 'sections.rich-text', content: null }], ['en']);
    purges = [];

    await shared().update({ documentId: ctaId, locale: 'en', data: { sections: cta('Purge edited') } });
    assert.equal(purges.length, 0, 'saving the draft changes nothing public');
    await shared().publish({ documentId: ctaId, locale: 'en' });
    assert.equal(purges.length, 1);
    assert.equal(purges[0].uid, SHARED);
    assert.equal(purges[0].action, 'publish');
    const refs = purges[0].referencedBy!.map((ref) => `${ref.documentId}:${ref.locale}`).sort();
    assert.deepEqual(refs, [`${a}:en`, `${a}:fr`, `${b}:en`].sort());
    assert.ok(purges[0].referencedBy!.every((ref) => ref.uid === PAGE));
  });

  it('after an unpublish, publishing it again puts it back on the published pages', async () => {
    const ctaId = await sharedCta('Comeback');
    const pageId = await pageWith('comeback', [placed(ctaId)]);
    await shared().unpublish({ documentId: ctaId, locale: 'en' });
    assert.deepEqual(await shownOn(pageId, 'en', 'published'), [null], 'unpublished: gone from the site');
    assert.deepEqual(await shownOn(pageId, 'fr', 'published'), ['Comeback FR'], 'the other locale stays');

    purges = [];
    await shared().publish({ documentId: ctaId, locale: 'en' });
    assert.deepEqual(await shownOn(pageId, 'en', 'published'), ['Comeback EN']);
    assert.deepEqual(await shownOn(pageId, 'fr', 'published'), ['Comeback FR']);
    assert.equal(purges.length, 1, 'one purge, once the links are back');
  });

  it('a page published while its shared section was a draft gets it when the section is published', async () => {
    const draft = await shared().create({ locale: 'en', data: { name: 'Late', sections: cta('Late') } });
    const pageId = await pageWith('late', [placed(draft.documentId), placed(draft.documentId)], ['en']);
    assert.deepEqual(await shownOn(pageId, 'en', 'published'), [null, null]);
    await shared().publish({ documentId: draft.documentId, locale: 'en' });
    assert.deepEqual(await shownOn(pageId, 'en', 'published'), ['Late', 'Late']);
  });

  it('deleting it purges the pages that placed it', async () => {
    const ctaId = await sharedCta('Gone');
    const pageId = await pageWith('gone', [placed(ctaId)], ['en']);
    purges = [];
    await shared().delete({ documentId: ctaId, locale: '*' });
    assert.equal(purges.length, 1);
    assert.equal(purges[0].action, 'delete');
    assert.deepEqual(purges[0].referencedBy!.map((ref) => ref.documentId), [pageId]);
    assert.deepEqual(await shownOn(pageId, 'en', 'published'), [null]);
  });
});

describe('used on', () => {
  it('GET /admin/shared-sections/:documentId/usage lists the pages of a locale, for an admin', async () => {
    const ctaId = await sharedCta('Usage');
    const a = await pageWith('usage-a', [placed(ctaId)]);
    await pageWith('usage-b', [placed(ctaId)], ['en']);
    const sync = app.requireDist('src/utils/shared-sections.js');
    const en = await sync.findReferences(app.strapi, ctaId, 'en');
    assert.equal(en.length, 2);
    const fr = await sync.findReferences(app.strapi, ctaId, 'fr');
    assert.deepEqual(fr, [{ uid: PAGE, documentId: a, locale: 'fr' }]);

    const anonymous = await fetch(`${app.url}/admin/shared-sections/${ctaId}/usage?locale=en`);
    assert.equal(anonymous.status, 401);

    const superAdmin = await app.strapi.service('admin::role').getSuperAdmin();
    const user = await app.strapi.service('admin::user').create({
      email: 'usage-admin@example.com',
      firstname: 'Usage',
      lastname: 'Admin',
      password: 'Usage-admin-password-1',
      registrationToken: null,
      isActive: true,
      roles: [superAdmin.id],
    });
    assert.ok(user.id);
    const login = await fetch(`${app.url}/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'usage-admin@example.com', password: 'Usage-admin-password-1' }),
    });
    const { data } = await login.json();
    const res = await fetch(`${app.url}/admin/shared-sections/${ctaId}/usage?locale=en`, { headers: { authorization: `Bearer ${data.token}` } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.length, 2);
    assert.deepEqual(body.data.map((ref: { title: string }) => ref.title).sort(), ['Title', 'Title']);
  });
});
