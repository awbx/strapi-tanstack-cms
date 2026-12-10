import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  markdownToRichText,
  parseRichTextDoc,
  richTextFieldValue,
  richTextToPlainText,
  safeUrl,
  toRichTextDoc,
  youtubeVideoId,
  type RichTextDoc,
} from './rich-text.ts';

const text = (value: string, marks?: unknown[]) => ({ type: 'text', text: value, ...(marks ? { marks } : {}) });
const p = (...content: unknown[]) => ({ type: 'paragraph', content });

describe('markdownToRichText', () => {
  it('converts headings, paragraphs and line breaks', () => {
    assert.deepEqual(markdownToRichText('# Title\n\n## Sub\n\nOne\nTwo'), {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [text('Title')] },
        { type: 'heading', attrs: { level: 2 }, content: [text('Sub')] },
        p(text('One'), { type: 'hardBreak' }, text('Two')),
      ],
    });
  });

  it('converts lists, quotes, code blocks and rules', () => {
    const doc = markdownToRichText('- a\n- b\n\n3. three\n4. four\n\n> quoted\n> **line**\n\n```ts\nconst x = 1\n```\n\n---');
    assert.deepEqual(doc.content, [
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(text('a'))] }, { type: 'listItem', content: [p(text('b'))] }] },
      {
        type: 'orderedList',
        attrs: { start: 3 },
        content: [{ type: 'listItem', content: [p(text('three'))] }, { type: 'listItem', content: [p(text('four'))] }],
      },
      { type: 'blockquote', content: [p(text('quoted'), { type: 'hardBreak' }, text('line', [{ type: 'bold' }]))] },
      { type: 'codeBlock', attrs: { language: 'ts' }, content: [text('const x = 1')] },
      { type: 'horizontalRule' },
    ]);
  });

  it('converts inline marks, nested', () => {
    const doc = markdownToRichText('**bold _both_** ~~gone~~ *it* `x` __b2__');
    assert.deepEqual(doc.content[0]!.content, [
      text('bold ', [{ type: 'bold' }]),
      text('both', [{ type: 'bold' }, { type: 'italic' }]),
      text(' '),
      text('gone', [{ type: 'strike' }]),
      text(' '),
      text('it', [{ type: 'italic' }]),
      text(' '),
      text('x', [{ type: 'code' }]),
      text(' '),
      text('b2', [{ type: 'bold' }]),
    ]);
  });

  it('keeps safe links, drops unsafe URLs but keeps their text', () => {
    const doc = markdownToRichText('[site](/events) [mail](mailto:a@b.c) [bad](javascript:alert) [x](data:text/html,hi)');
    const nodes = doc.content[0]!.content!;
    assert.deepEqual(nodes[0], text('site', [{ type: 'link', attrs: { href: '/events' } }]));
    assert.deepEqual(nodes[2], text('mail', [{ type: 'link', attrs: { href: 'mailto:a@b.c' } }]));
    assert.equal(richTextToPlainText(doc), 'site mail bad x');
    assert.ok(!JSON.stringify(doc).includes('javascript:'));
    assert.ok(!JSON.stringify(doc).includes('data:'));
  });

  it('turns an image into its own block, splitting the paragraph', () => {
    const doc = markdownToRichText('Before ![A cat](/uploads/cat.jpg "Title") after');
    assert.deepEqual(doc.content, [
      p(text('Before ')),
      { type: 'image', attrs: { src: '/uploads/cat.jpg', alt: 'A cat', title: 'Title' } },
      p(text(' after')),
    ]);
    assert.deepEqual(markdownToRichText('![x](javascript:alert)').content, [p(text('x'))]);
  });

  it('keeps raw HTML as text', () => {
    const doc = markdownToRichText('<img src=x onerror="alert(1)">');
    assert.deepEqual(doc.content, [p(text('<img src=x onerror="alert(1)">'))]);
  });

  it('returns an empty document for empty input', () => {
    assert.deepEqual(markdownToRichText(''), { type: 'doc', content: [] });
  });
});

describe('parseRichTextDoc / toRichTextDoc', () => {
  const doc: RichTextDoc = { type: 'doc', content: [p(text('Hi'))] as RichTextDoc['content'] };

  it('reads the JSON string the editor stores, and objects', () => {
    assert.deepEqual(parseRichTextDoc(JSON.stringify(doc)), doc);
    assert.deepEqual(parseRichTextDoc(doc), doc);
    assert.equal(parseRichTextDoc('# Markdown'), null);
    assert.equal(parseRichTextDoc('{not json'), null);
    assert.equal(parseRichTextDoc('{"type":"paragraph"}'), null);
    assert.equal(parseRichTextDoc(null), null);
  });

  it('reads Markdown as a fallback, null when empty', () => {
    assert.deepEqual(toRichTextDoc(JSON.stringify(doc)), doc);
    assert.deepEqual(toRichTextDoc('Hi'), doc);
    assert.equal(toRichTextDoc(''), null);
    assert.equal(toRichTextDoc('   '), null);
    assert.equal(toRichTextDoc(undefined), null);
    assert.equal(toRichTextDoc('{"type":"doc","content":[]}'), null);
  });
});

describe('richTextFieldValue', () => {
  it('converts Markdown once and leaves everything else', () => {
    const converted = richTextFieldValue('**Hi**');
    assert.equal(typeof converted, 'string');
    assert.deepEqual(JSON.parse(converted as string), { type: 'doc', content: [p(text('Hi', [{ type: 'bold' }]))] });
    assert.equal(richTextFieldValue(converted), converted);
    assert.equal(richTextFieldValue(''), '');
    assert.equal(richTextFieldValue(null), null);
    assert.equal(richTextFieldValue(undefined), undefined);
  });
});

describe('safeUrl', () => {
  it('allows web, mail, phone and site URLs', () => {
    for (const url of ['https://x.com', 'http://x.com', 'mailto:a@b.c', 'tel:+33', '/a', '#top', '?q=1', 'page']) {
      assert.equal(safeUrl(url), url);
    }
  });

  it('refuses script, data and protocol-relative URLs', () => {
    for (const url of ['javascript:alert(1)', 'JaVaScRiPt:x', 'java\tscript:x', ' javascript:x', 'data:text/html,x', 'vbscript:x', '//evil.com', '\\\\evil', '', 42]) {
      assert.equal(safeUrl(url), undefined, String(url));
    }
  });
});

describe('richTextToPlainText', () => {
  it('joins blocks with spaces', () => {
    assert.equal(richTextToPlainText(markdownToRichText('# A\n\nB **c**\nd\n\n- e')), 'A B c d e');
    assert.equal(richTextToPlainText(null), '');
  });
});

describe('youtubeVideoId', () => {
  it('reads the id of YouTube URLs', () => {
    for (const url of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtube.com/watch?v=dQw4w9WgXcQ&t=10s',
      'https://youtu.be/dQw4w9WgXcQ?si=x',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      'https://m.youtube.com/shorts/dQw4w9WgXcQ',
    ]) {
      assert.equal(youtubeVideoId(url), 'dQw4w9WgXcQ', url);
    }
  });

  it('refuses other hosts, schemes and ids', () => {
    for (const url of [
      'https://evil.com/watch?v=dQw4w9WgXcQ',
      'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ',
      'javascript:alert(1)//youtube.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/watch?v=short',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ"><script>',
      'not a url',
      null,
    ]) {
      assert.equal(youtubeVideoId(url), undefined, String(url));
    }
  });
});
