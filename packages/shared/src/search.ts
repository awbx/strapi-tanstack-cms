/**
 * Site search, the parts Strapi (which builds the index documents) and the
 * client (which queries them and links to the hits) must agree on: the
 * content types, the document shape, the site's URL rules, and the text
 * extraction from rich text (Tiptap JSON) and page sections.
 *
 * Framework-free and unit-tested (search.test.ts).
 */
import { parseRichTextDoc, toRichTextDoc, type RichTextNode } from './rich-text.ts';

/** What the index holds, by Strapi model name (`api::<type>.<type>`). */
export const SEARCH_CONTENT_TYPES = ['page', 'article', 'event'] as const;
export type SearchContentType = (typeof SEARCH_CONTENT_TYPES)[number];

export const isSearchContentType = (value: unknown): value is SearchContentType =>
  typeof value === 'string' && (SEARCH_CONTENT_TYPES as readonly string[]).includes(value);

/** The index name unless `MEILISEARCH_INDEX` says otherwise. */
export const DEFAULT_SEARCH_INDEX = 'content';

/** The longest `body` indexed, in characters: enough for any page, bounded for Meilisearch. */
export const MAX_SEARCH_BODY_LENGTH = 20_000;

/**
 * One document of the index: one per published document and locale. The
 * primary key is the plugin's `_meilisearch_id`, the same value as `id`.
 */
export interface SearchDocument {
  /** `<type>-<documentId>-<locale>` */
  id: string;
  type: SearchContentType;
  documentId: string;
  locale: string;
  title: string;
  excerpt: string;
  /** Plain text of the rich text and the page's sections. */
  body: string;
  /** The localized site path (`/articles/x`, `/fr/articles/x`). */
  url: string;
  /** Category slug (articles, events), for the `category` filter. */
  category: string | null;
  categoryName: string | null;
  /** ISO date (UTC, fixed width): sorted as a string, it sorts by date. */
  publishedAt: string | null;
  /**
   * The cover or share image's URL (as Strapi serves it: a path or absolute),
   * alt text and, when the editor set one, its focal point (percent).
   */
  image: { url: string; alt: string | null; focalPoint?: { x: number; y: number } } | null;
}

export const searchDocumentId = (type: SearchContentType, documentId: string, locale: string) =>
  `${type}-${documentId}-${locale}`;

// ─── URLs ──────────────────────────────────────────────────────────────────────

/**
 * A document's unprefixed site path from its slug: the client's routes
 * (`/`, `/$slug`, `/articles/$articleSlug`, `/events/$eventSlug`). A page's
 * slug may hold slashes and is not encoded; the page with an empty slug is
 * the home page.
 */
export function contentPath(type: SearchContentType, slug: string | null | undefined): string {
  const value = slug ?? '';
  switch (type) {
    case 'page':
      return value ? `/${value.replace(/^\/+/, '')}` : '/';
    case 'article':
      return `/articles/${encodeURIComponent(value)}`;
    case 'event':
      return `/events/${encodeURIComponent(value)}`;
  }
}

/**
 * `path` in `locale`: the default locale has no prefix (`/about`), the others
 * do (`/fr/about`, `/fr` for the home page). The client's `localizeHref` for
 * site paths.
 */
export function localizePath(path: string, locale: string, defaultLocale: string): string {
  if (!locale || locale === defaultLocale) return path;
  return `/${locale}${path === '/' ? '' : path}`;
}

// ─── Text ──────────────────────────────────────────────────────────────────────

/** Nodes whose text is not prose: an embed has a URL, not words. */
const SKIPPED_NODES = new Set(['youtube', 'horizontalRule']);
const MAX_DEPTH = 64;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Clips to `max` characters at a word boundary when there is one close by. */
export function clipText(text: string, max = MAX_SEARCH_BODY_LENGTH): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return space > max * 0.9 ? cut.slice(0, space) : cut;
}

function walkRichText(node: unknown, parts: string[], depth: number) {
  if (!isObject(node) || depth > MAX_DEPTH) return;
  const type = typeof node.type === 'string' ? node.type : '';
  if (SKIPPED_NODES.has(type)) return;
  if (type === 'text') {
    if (typeof node.text === 'string') parts.push(node.text);
    return;
  }
  if (type === 'hardBreak') {
    parts.push(' ');
    return;
  }
  // An image's alt text is what it says in words.
  if (type === 'image' && isObject(node.attrs) && typeof node.attrs.alt === 'string') {
    parts.push(' ', node.attrs.alt, ' ');
    return;
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) walkRichText(child, parts, depth + 1);
  }
  // Blocks (paragraphs, headings, list items, table cells) end a word.
  parts.push(' ');
}

/**
 * The plain text of a rich-text value, for the index: Tiptap JSON (the
 * string the editor stores, or the parsed object), Markdown from before the
 * migration (converted as the client renders it), or plain text. Never
 * throws: malformed nodes and unknown types are skipped, their text kept when
 * they have any.
 */
export function richTextToSearchText(value: unknown): string {
  if (value === null || value === undefined) return '';
  let doc: RichTextNode | null = null;
  if (isObject(value)) doc = parseRichTextDoc(value) ?? (value as unknown as RichTextNode);
  else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    doc = parseRichTextDoc(trimmed);
    // Not JSON: Markdown or plain text. Malformed JSON stays text too.
    if (!doc) doc = trimmed.startsWith('{') ? null : toRichTextDoc(trimmed);
    if (!doc) return collapse(trimmed.startsWith('{') ? '' : trimmed);
  } else return '';
  const parts: string[] = [];
  walkRichText(doc, parts, 0);
  return collapse(parts.join(''));
}

/**
 * Keys of a page section (and its nested components) that hold words a
 * visitor reads. URLs, enum values, numbers, media and form plumbing
 * (placeholders, privacy paths) stay out.
 */
const SECTION_TEXT_KEYS = new Set([
  'title',
  'label',
  'description',
  'text',
  'content',
  'smallTextWithLink',
  'name',
  'authorName',
  'authorTitle',
  'successMessage',
]);

/** Nested components to read through (and keys never to follow). */
const SECTION_SKIPPED_KEYS = new Set([
  'id',
  '__component',
  'buttons',
  'button',
  'submitButton',
  'link',
  'links',
  'viewAllLink',
  'logos',
  'picture',
  'poster',
  'video',
  'media',
  'icon',
  'logo',
]);

const isMedia = (value: Record<string, unknown>) => typeof value.mime === 'string' || typeof value.hash === 'string';

function walkSection(value: unknown, parts: string[], depth: number) {
  if (depth > MAX_DEPTH) return;
  if (Array.isArray(value)) {
    for (const item of value) walkSection(item, parts, depth + 1);
    return;
  }
  if (!isObject(value) || isMedia(value)) return;
  // A shared section placed in the page: its sections are the page's text
  // (not its name, which is for editors).
  if (value.__component === 'sections.shared-section') {
    const shared = value.sharedSection;
    if (isObject(shared)) walkSection(shared.sections, parts, depth + 1);
    return;
  }
  for (const [key, field] of Object.entries(value)) {
    if (SECTION_SKIPPED_KEYS.has(key) || field === null || field === undefined) continue;
    if (SECTION_TEXT_KEYS.has(key) && (typeof field === 'string' || isObject(field))) {
      const text = richTextToSearchText(field);
      if (text) parts.push(text);
    } else if (typeof field === 'object') {
      // Repeatable and nested components: features, plans, testimonials.
      walkSection(field, parts, depth + 1);
    }
  }
}

/**
 * The text of a page's dynamic zone (or any component data): its titles,
 * descriptions and rich text, in order, one space between.
 */
export function sectionsToSearchText(sections: unknown): string {
  const parts: string[] = [];
  walkSection(sections, parts, 0);
  return collapse(parts.join(' '));
}
