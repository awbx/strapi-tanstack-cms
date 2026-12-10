/**
 * Rich text as Tiptap (ProseMirror) JSON: what the Tiptap editor plugin
 * (@notum-cz/strapi-plugin-tiptap-editor) stores, as a JSON string, in the
 * fields that used Strapi's Markdown `richtext` before.
 *
 * Shared by Strapi (the seed and the one-time conversion of Markdown values
 * at boot) and the client (which renders the JSON, and converts a Markdown
 * value that was not migrated yet the same way).
 */

/** The custom field's uid in schema.json (`"customField": ...`). */
export const TIPTAP_FIELD = 'plugin::tiptap-editor.RichText';

export interface RichTextMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface RichTextNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichTextNode[];
  marks?: RichTextMark[];
  text?: string;
}

export interface RichTextDoc extends RichTextNode {
  type: 'doc';
  content: RichTextNode[];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A Tiptap document: `{ type: 'doc', content: [...] }`. */
export function isRichTextDoc(value: unknown): value is RichTextDoc {
  return isObject(value) && value.type === 'doc' && (value.content === undefined || Array.isArray(value.content));
}

/**
 * The Tiptap document a field value holds (the JSON string the editor saves,
 * or the parsed object), or null when it is something else: Markdown from
 * before the migration, plain text, malformed JSON.
 */
export function parseRichTextDoc(value: unknown): RichTextDoc | null {
  if (isRichTextDoc(value)) return { ...value, content: value.content ?? [] };
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return isRichTextDoc(parsed) ? { ...parsed, content: parsed.content ?? [] } : null;
  } catch {
    return null;
  }
}

/**
 * Any rich-text value as a document: Tiptap JSON as is, anything else read as
 * Markdown (the format of Strapi's `richtext`). Null when empty.
 */
export function toRichTextDoc(value: unknown): RichTextDoc | null {
  if (value === null || value === undefined) return null;
  const doc = parseRichTextDoc(value);
  if (doc) return doc.content.length ? doc : null;
  if (typeof value !== 'string' || !value.trim()) return null;
  const converted = markdownToRichText(value);
  return converted.content.length ? converted : null;
}

/**
 * The value to store for a rich-text field: Markdown (or plain text)
 * converted to the editor's JSON string. Tiptap JSON, empty values and
 * non-strings are returned unchanged, so it can run on any value, any number
 * of times.
 */
export function richTextFieldValue<T>(value: T): T | string {
  if (typeof value !== 'string' || !value.trim() || parseRichTextDoc(value)) return value;
  return JSON.stringify(markdownToRichText(value));
}

/** The document's text, blocks separated by a space (for lengths, summaries, plain contexts). */
export function richTextToPlainText(doc: RichTextNode | null | undefined): string {
  if (!doc) return '';
  const parts: string[] = [];
  const walk = (node: RichTextNode) => {
    if (node.type === 'text') parts.push(node.text ?? '');
    else if (node.type === 'hardBreak') parts.push(' ');
    for (const child of node.content ?? []) walk(child);
    if (node.type !== 'text' && node.type !== 'hardBreak' && node.type !== 'doc') parts.push(' ');
  };
  walk(doc);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

/**
 * Links and images only to http(s), mail, phone, or this site (a path, an
 * anchor, a query); anything else (`javascript:`, `data:`, `vbscript:`...) is
 * undefined. Protocol-relative URLs (`//host`) are refused too.
 */
export function safeUrl(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  // Browsers drop tabs and newlines inside URLs: "java\tscript:" is javascript:.
  const compact = trimmed.replace(/[\u0000- \u007f]/g, '');
  if (/^(https?:|mailto:|tel:)/i.test(compact)) return trimmed;
  if (compact.startsWith('//') || compact.startsWith('\\')) return undefined;
  if (/^[a-z][a-z0-9+.-]*:/i.test(compact)) return undefined;
  return trimmed;
}

// ─── Markdown -> Tiptap ───────────────────────────────────────────────────────

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const LIST_ITEM = /^\s{0,3}([*+-]|\d+[.)])\s+(.*)$/;
const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const FENCE = /^\s{0,3}(```|~~~)\s*([\w+-]*)/;
const QUOTE = /^\s{0,3}>/;

const INLINE =
  /`([^`]+)`|!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"([^"]*)")?\s*\)|\[([^\]]+)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|\*(?!\s)(.+?)\*|(?<![\w])_(?!\s)(.+?)_(?![\w])/;

/**
 * Markdown, as editors typed it in Strapi's `richtext` field, to a Tiptap
 * document: headings, paragraphs (a line break stays a line break), bullet
 * and numbered lists, quotes, fenced code, rules, links, images, bold,
 * italic, strikethrough and inline code. Raw HTML stays text. Links and
 * images to unsafe URLs keep their text and lose the URL.
 */
export function markdownToRichText(source: string): RichTextDoc {
  return { type: 'doc', content: blocks(source) };
}

function blocks(source: string): RichTextNode[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: RichTextNode[] = [];
  let i = 0;

  const startsBlock = (line: string) =>
    HEADING.test(line) || LIST_ITEM.test(line) || HR.test(line) || FENCE.test(line) || QUOTE.test(line);

  while (i < lines.length) {
    const line = lines[i]!;

    if (!line.trim()) {
      i++;
      continue;
    }

    const fence = line.match(FENCE);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trimStart().startsWith(fence[1]!)) body.push(lines[i++]!);
      i++;
      const text = body.join('\n');
      out.push({
        type: 'codeBlock',
        attrs: { language: fence[2] || null },
        ...(text ? { content: [{ type: 'text', text }] } : {}),
      });
      continue;
    }

    const heading = line.match(HEADING);
    if (heading) {
      const content = inline(heading[2]!);
      out.push({ type: 'heading', attrs: { level: heading[1]!.length }, ...(content.length ? { content } : {}) });
      i++;
      continue;
    }

    if (HR.test(line)) {
      out.push({ type: 'horizontalRule' });
      i++;
      continue;
    }

    if (QUOTE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && lines[i]!.trim() && QUOTE.test(lines[i]!)) {
        body.push(lines[i++]!.replace(/^\s{0,3}>\s?/, ''));
      }
      const content = blocks(body.join('\n'));
      out.push({ type: 'blockquote', content: content.length ? content : [{ type: 'paragraph' }] });
      continue;
    }

    const item = line.match(LIST_ITEM);
    if (item) {
      const ordered = /\d/.test(item[1]!);
      const start = ordered ? parseInt(item[1]!, 10) : 1;
      const items: string[] = [];
      while (i < lines.length) {
        const current = lines[i]!;
        const next = current.match(LIST_ITEM);
        if (next && /\d/.test(next[1]!) === ordered) items.push(next[2]!);
        else if (current.trim() && /^\s+/.test(current) && items.length) items[items.length - 1] += ' ' + current.trim();
        else break;
        i++;
      }
      out.push({
        type: ordered ? 'orderedList' : 'bulletList',
        ...(ordered ? { attrs: { start } } : {}),
        content: items.map((text) => ({ type: 'listItem', content: paragraphs([text]) })),
      });
      continue;
    }

    const paragraph: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !(paragraph.length && startsBlock(lines[i]!))) {
      paragraph.push(lines[i++]!.trim());
    }
    out.push(...paragraphs(paragraph));
  }

  return out;
}

/**
 * A paragraph's lines (joined by hard breaks). Images are blocks in the
 * editor, so a paragraph holding one is split around it.
 */
function paragraphs(lines: string[]): RichTextNode[] {
  const inlineNodes: RichTextNode[] = [];
  lines.forEach((line, l) => {
    if (l > 0) inlineNodes.push({ type: 'hardBreak' });
    inlineNodes.push(...inline(line));
  });

  const out: RichTextNode[] = [];
  let run: RichTextNode[] = [];
  const flush = () => {
    while (run[0]?.type === 'hardBreak') run.shift();
    while (run[run.length - 1]?.type === 'hardBreak') run.pop();
    if (run.some((n) => n.type !== 'text' || n.text!.trim())) out.push({ type: 'paragraph', content: run });
    run = [];
  };
  for (const node of inlineNodes) {
    if (node.type === 'image') {
      flush();
      out.push(node);
    } else run.push(node);
  }
  flush();
  return out.length ? out : [{ type: 'paragraph' }];
}

function inline(text: string, marks: RichTextMark[] = []): RichTextNode[] {
  const out: RichTextNode[] = [];
  const pushText = (value: string, extra: RichTextMark[] = marks) => {
    if (!value) return;
    out.push({ type: 'text', text: value, ...(extra.length ? { marks: extra } : {}) });
  };
  let rest = text;

  while (rest) {
    const m = rest.match(INLINE);
    if (!m || m.index === undefined) {
      pushText(rest);
      break;
    }
    if (m.index > 0) pushText(rest.slice(0, m.index));
    const [, code, imgAlt, imgUrl, imgTitle, linkText, linkUrl, strong1, strong2, del, em1, em2] = m;

    // Tiptap's code mark excludes every other mark.
    if (code !== undefined) pushText(code, [{ type: 'code' }]);
    else if (imgUrl !== undefined) {
      const src = safeUrl(imgUrl);
      if (src) out.push({ type: 'image', attrs: { src, alt: imgAlt || null, title: imgTitle || null } });
      else pushText(imgAlt ?? '');
    } else if (linkUrl !== undefined) {
      const href = safeUrl(linkUrl);
      out.push(...inline(linkText!, href ? [...marks, { type: 'link', attrs: { href } }] : marks));
    } else if (strong1 !== undefined || strong2 !== undefined) out.push(...inline((strong1 ?? strong2)!, [...marks, { type: 'bold' }]));
    else if (del !== undefined) out.push(...inline(del, [...marks, { type: 'strike' }]));
    else out.push(...inline((em1 ?? em2)!, [...marks, { type: 'italic' }]));

    rest = rest.slice(m.index + m[0].length);
  }

  return out;
}

// ─── YouTube ──────────────────────────────────────────────────────────────────

/** The `youtube` node (a custom component registered in apps/strapi/src/admin/app.tsx). */
export const YOUTUBE_NODE = 'youtube';

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);

/**
 * The video id of a YouTube URL (watch?v=, youtu.be/, /embed/, /shorts/,
 * /live/), or undefined for anything else: the site only ever embeds
 * youtube-nocookie.com/embed/<id>, never the URL an editor typed.
 */
export function youtubeVideoId(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return undefined;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
  const host = parsed.hostname.toLowerCase();
  let id: string | null | undefined;
  if (host === 'youtu.be') id = parsed.pathname.split('/')[1];
  else if (YOUTUBE_HOSTS.has(host)) {
    const [, kind, value] = parsed.pathname.split('/');
    if (kind === 'watch') id = parsed.searchParams.get('v');
    else if (['embed', 'shorts', 'live', 'v'].includes(kind ?? '')) id = value;
  }
  return id && YOUTUBE_ID.test(id) ? id : undefined;
}
