/**
 * Rich text: the Tiptap editor's custom field on every former `richtext`
 * field, the seed's Markdown converted as it is written, and the Markdown of
 * an existing database converted to Tiptap JSON at boot.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { TIPTAP_FIELD, parseRichTextDoc } from '@cms/shared/rich-text';

import { convertRichTextData, migrateRichText, richTextColumns } from '../src/utils/rich-text.ts';
import { startStrapi } from './harness.ts';

let app: Awaited<ReturnType<typeof startStrapi>>;

before(async () => {
  app = await startStrapi();
});

after(async () => {
  await app?.stop();
});

const metadata = { metaTitle: 'Title', metaDescription: 'Description' };
const getSchema = (uid: string) => app.strapi.getModel(uid);

describe('rich-text fields', () => {
  it('use the Tiptap custom field, registered by the plugin', () => {
    assert.ok(app.strapi.get('custom-fields').getAll()[TIPTAP_FIELD]);
    const columns = richTextColumns(app.strapi).map(({ uid, table, column }) => `${uid} ${table}.${column}`).sort();
    assert.deepEqual(columns, [
      'api::article.article articles.content',
      'api::author.author authors.bio',
      'api::cookie-consent.cookie-consent cookie_consents.text',
      'api::event.event events.description',
      'elements.notification-banner components_elements_notification_banners.text',
      'sections.hero components_slices_heroes.small_text_with_link',
      'sections.rich-text components_sections_rich_texts.content',
    ]);
  });

  it('presets are the ones the schemas name', () => {
    const presets = app.strapi.config.get('plugin::tiptap-editor.presets');
    for (const uid of ['api::article.article', 'api::author.author', 'api::event.event', 'api::cookie-consent.cookie-consent', 'sections.rich-text', 'sections.hero', 'elements.notification-banner']) {
      for (const attr of Object.values(getSchema(uid).attributes) as Array<{ customField?: string; options?: { preset?: string } }>) {
        if (attr.customField === TIPTAP_FIELD) assert.ok(presets[attr.options!.preset!], `${uid}: preset ${attr.options?.preset}`);
      }
    }
  });
});

describe('seed conversion', () => {
  it('converts rich text in fields, components and dynamic zones, and nothing else', () => {
    const page = convertRichTextData(getSchema, 'api::page.page', {
      slug: 'about',
      shortName: '**not rich text**',
      contentSections: [
        { __component: 'sections.rich-text', content: '# About\n\nText' },
        { __component: 'sections.hero', title: 'Hi', smallTextWithLink: 'Read [more](/more)' },
      ],
    });
    assert.equal(page.shortName, '**not rich text**');
    assert.equal(parseRichTextDoc(page.contentSections[0]!.content)!.content[0]!.type, 'heading');
    assert.ok(parseRichTextDoc(page.contentSections[1]!.smallTextWithLink));
    assert.equal(page.contentSections[1]!.title, 'Hi');

    // A shared section's sections, like a page's.
    const shared = convertRichTextData(getSchema, 'api::shared-section.shared-section', {
      name: '**Name**',
      sections: [{ __component: 'sections.rich-text', content: '## Shared\n\nText' }],
    });
    assert.equal(shared.name, '**Name**');
    assert.equal(parseRichTextDoc(shared.sections[0]!.content)!.content[0]!.type, 'heading');

    const global = convertRichTextData(getSchema, 'api::global.global', {
      notificationBanner: [{ type: 'info', text: 'Hello [there](/x)' }],
    });
    assert.ok(parseRichTextDoc(global.notificationBanner[0]!.text));
  });
});

describe('Markdown in an existing database', () => {
  it('is converted in place, drafts and published, components included; then left alone', async () => {
    const docs = app.strapi.documents;
    // Written as a database from before the switch holds it: Markdown strings.
    const article = await docs('api::article.article').create({
      data: { title: 'Old', slug: 'old', content: '## Heading\n\n- one\n- [two](https://example.com)' },
      status: 'published',
    });
    const page = await docs('api::page.page').create({
      data: { slug: 'old-page', shortName: 'Old', metadata, contentSections: [{ __component: 'sections.rich-text', content: 'Plain **bold**' }] },
    });
    const already = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'New' }] }] });
    await docs('api::event.event').create({ data: { title: 'New', slug: 'new', startDate: '2027-01-01T10:00:00.000Z', description: already } });

    const columns = richTextColumns(app.strapi);
    const converted = await migrateRichText(app.strapi.db.connection, columns);
    assert.equal(converted, 3, 'article draft + published, the section');

    for (const status of ['draft', 'published'] as const) {
      const found = await docs('api::article.article').findOne({ documentId: article.documentId, status });
      const doc = parseRichTextDoc(found!.content);
      assert.ok(doc, status);
      assert.deepEqual(doc.content.map((n) => n.type), ['heading', 'bulletList']);
    }
    const foundPage = await docs('api::page.page').findOne({ documentId: page.documentId, populate: ['contentSections'] });
    assert.equal(parseRichTextDoc(foundPage!.contentSections[0].content)!.content[0]!.content![1]!.marks![0]!.type, 'bold');
    const event = await app.strapi.db.query('api::event.event').findOne({ where: { slug: 'new' } });
    assert.equal(event.description, already);

    assert.equal(await migrateRichText(app.strapi.db.connection, columns), 0);
  });

  it('skips a table or column that is not there, without a schema lookup', async () => {
    const missing = [
      { table: 'no_such_table', column: 'content' },
      { table: 'articles', column: 'no_such_column' },
    ];
    assert.equal(await migrateRichText(app.strapi.db.connection, missing), 0);
  });
});
