import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  clipText,
  contentPath,
  isSearchContentType,
  localizePath,
  richTextToSearchText,
  searchDocumentId,
  sectionsToSearchText,
} from './search.ts';

const doc = (...content: unknown[]) => ({ type: 'doc', content });
const p = (...content: unknown[]) => ({ type: 'paragraph', content });
const t = (text: string, marks?: unknown[]) => ({ type: 'text', text, ...(marks && { marks }) });

describe('richTextToSearchText', () => {
  it('reads Tiptap JSON, as the editor stores it (a string) and parsed', () => {
    const value = doc({ type: 'heading', attrs: { level: 2 }, content: [t('Hello')] }, p(t('big '), t('world', [{ type: 'bold' }])));
    assert.equal(richTextToSearchText(JSON.stringify(value)), 'Hello big world');
    assert.equal(richTextToSearchText(value), 'Hello big world');
  });

  it('separates blocks, list items, table cells and hard breaks', () => {
    const value = doc(
      p(t('one'), { type: 'hardBreak' }, t('two')),
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('a'))] }, { type: 'listItem', content: [p(t('b'))] }] },
      {
        type: 'table',
        content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('c1'))] }, { type: 'tableHeader', content: [p(t('c2'))] }] }],
      },
      { type: 'codeBlock', content: [t('npm i')] },
    );
    assert.equal(richTextToSearchText(value), 'one two a b c1 c2 npm i');
  });

  it('keeps image alt text, skips embeds and rules', () => {
    const value = doc(
      p(t('before')),
      { type: 'image', attrs: { src: '/uploads/x.png', alt: 'A red bike' } },
      { type: 'youtube', attrs: { src: 'https://youtu.be/abc' } },
      { type: 'horizontalRule' },
      p(t('after')),
    );
    assert.equal(richTextToSearchText(value), 'before A red bike after');
  });

  it('reads Markdown from before the migration, and plain text', () => {
    assert.equal(richTextToSearchText('## Title\n\nSome **bold** [link](https://x.y) text'), 'Title Some bold link text');
    assert.equal(richTextToSearchText('  just   words '), 'just words');
  });

  it('never throws on malformed values', () => {
    assert.equal(richTextToSearchText(null), '');
    assert.equal(richTextToSearchText(undefined), '');
    assert.equal(richTextToSearchText(42), '');
    assert.equal(richTextToSearchText(''), '');
    assert.equal(richTextToSearchText('{"type":"doc","content":['), '');
    assert.equal(richTextToSearchText({ type: 'doc', content: [null, 3, { type: 'text', text: 5 }, p(t('ok'))] }), 'ok');
    assert.equal(richTextToSearchText({ type: 'mystery', content: [t('kept')] }), 'kept');
  });

  it('stops at absurd depth instead of overflowing the stack', () => {
    let node: Record<string, unknown> = t('deep');
    for (let i = 0; i < 10_000; i++) node = { type: 'blockquote', content: [node] };
    assert.equal(richTextToSearchText(doc(node, p(t('shallow')))), 'shallow');
  });
});

describe('sectionsToSearchText', () => {
  it("reads a page's sections: titles, descriptions, rich text, nested components", () => {
    const sections = [
      {
        __component: 'sections.hero',
        id: 1,
        title: 'Build faster',
        label: 'New',
        description: 'The best CMS',
        smallTextWithLink: JSON.stringify(doc(p(t('Read the docs')))),
        picture: { url: '/uploads/hero.png', mime: 'image/png', name: 'hero.png', alternativeText: 'x' },
        buttons: [{ text: 'Get started', url: '/start' }],
      },
      { __component: 'sections.rich-text', id: 2, content: JSON.stringify(doc(p(t('Long form'))) ) },
      {
        __component: 'sections.pricing',
        id: 3,
        title: 'Pricing',
        plans: [{ name: 'Pro', description: 'For teams', price: 29, isRecommended: true, features: [{ name: 'SSO' }] }],
      },
      {
        __component: 'sections.testimonials-group',
        testimonials: [{ text: 'Great', authorName: 'Ada', authorTitle: 'CTO', link: 'https://example.com' }],
        logos: [{ title: 'Acme logo' }],
      },
      { __component: 'sections.lead-form', title: 'Stay in touch', emailPlaceholder: 'you@example.com', location: 'footer' },
    ];
    assert.equal(
      sectionsToSearchText(sections),
      'Build faster New The best CMS Read the docs Long form Pricing Pro For teams SSO Great Ada CTO Stay in touch',
    );
  });

  it("reads a shared section's sections as the page's own, not its name", () => {
    const sections = [
      { __component: 'sections.hero', title: 'Welcome' },
      {
        __component: 'sections.shared-section',
        id: 3,
        sharedSection: {
          documentId: 'abc',
          name: 'Editors only: CTA',
          sections: [{ __component: 'sections.bottom-actions', title: 'Ready when your team is', buttons: [{ text: 'Start' }] }],
        },
      },
      { __component: 'sections.shared-section', id: 4, sharedSection: null },
    ];
    assert.equal(sectionsToSearchText(sections), 'Welcome Ready when your team is');
  });

  it('ignores garbage', () => {
    assert.equal(sectionsToSearchText(null), '');
    assert.equal(sectionsToSearchText('text'), '');
    assert.equal(sectionsToSearchText([null, 1, { title: null }, { title: 3 }]), '');
  });
});

describe('URLs', () => {
  it('builds the client routes', () => {
    assert.equal(contentPath('page', ''), '/');
    assert.equal(contentPath('page', null), '/');
    assert.equal(contentPath('page', 'about'), '/about');
    assert.equal(contentPath('page', 'company/team'), '/company/team');
    assert.equal(contentPath('article', 'hello world'), '/articles/hello%20world');
    assert.equal(contentPath('event', 'launch'), '/events/launch');
  });

  it('prefixes every locale but the default', () => {
    assert.equal(localizePath('/articles/x', 'en', 'en'), '/articles/x');
    assert.equal(localizePath('/articles/x', 'fr', 'en'), '/fr/articles/x');
    assert.equal(localizePath('/', 'fr', 'en'), '/fr');
    assert.equal(localizePath('/', 'en', 'en'), '/');
  });

  it('names documents <type>-<documentId>-<locale>', () => {
    assert.equal(searchDocumentId('article', 'abc', 'fr'), 'article-abc-fr');
    assert.equal(isSearchContentType('event'), true);
    assert.equal(isSearchContentType('category'), false);
  });
});

describe('clipText', () => {
  it('clips long text at a word boundary', () => {
    assert.equal(clipText('short', 10), 'short');
    assert.equal(clipText('aaaa bbbb cccc', 12), 'aaaa bbbb cc');
    assert.equal(clipText('aaaaaaaaa bbbb', 11).length <= 11, true);
  });
});
