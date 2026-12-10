/// <reference lib="dom" />
/**
 * Cleanup of HTML pasted from Word, LibreOffice and Google Docs into the
 * rich-text editor, before ProseMirror parses it (the Tiptap editor's
 * `transformPastedHTML`, hooked in apps/strapi/src/admin/app.tsx).
 *
 * Office HTML describes a printed page: lists are paragraphs with a marker
 * glyph and an `mso-list` style, heading numbers come from list numbering,
 * spacing is empty paragraphs, the table of contents carries page numbers,
 * images point at the author's disk. Read as is, it gives empty numbered
 * list items, gaps of empty paragraphs and dead links. `cleanWordHtml` turns
 * it into the plain structure the editor's schema holds: headings, real
 * (nested) lists, paragraphs, tables, links, bold/italic/underline/strike.
 *
 * Pure and DOM-based (the global `DOMParser`: the browser, or jsdom /
 * happy-dom in tests). HTML that does not come from an office suite is
 * returned unchanged.
 */

/** Links kept: the web, mail and phone. Bookmarks, `file://` and the rest lose the link, keep the text. */
function safeHref(href: string | null): string | undefined {
  const trimmed = href?.trim() ?? '';
  return /^(https?:|mailto:|tel:)/i.test(trimmed.replace(/[\u0000- \u007f]/g, '')) ? trimmed : undefined;
}

export interface PasteCleanup {
  /** The cleaned HTML (the input, unchanged, when it is not office HTML). */
  html: string;
  /** Images in the pasted content that were removed: local files, embedded data. */
  droppedImages: number;
}

export interface CleanWordHtmlOptions {
  /**
   * The heading levels the editor allows (the preset's `heading.levels`).
   * Headings move down so the document's top level lands on the first allowed
   * one (a Word "Heading 1" becomes an H2 where H1 is the page title), and
   * deeper levels are capped at the last.
   */
  headingLevels?: readonly number[];
}

const OFFICE_MARKERS = [
  /urn:schemas-microsoft-com:office/i,
  /class=["']?Mso/,
  /\bmso-[a-z]/i,
  /docs-internal-guid/i,
  /<meta[^>]*content=["']?LibreOffice/i,
  /<meta[^>]*content=["']?OpenOffice/i,
];

/** Whether pasted HTML comes from Word, LibreOffice / OpenOffice or Google Docs. */
export function isOfficeHtml(html: string): boolean {
  return OFFICE_MARKERS.some((marker) => marker.test(html));
}

const ELEMENT = 1;
const TEXT = 3;
const COMMENT = 8;

const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const LIST_TAGS = new Set(['ol', 'ul']);
/** Elements kept (their attributes filtered); anything else is unwrapped or removed. */
const KEPT_TAGS = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'hr', 'br',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th',
  'a', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'img',
]);
/** Removed with their content. */
const DROPPED_TAGS = new Set([
  'script', 'style', 'meta', 'link', 'title', 'head', 'xml', 'template', 'noscript',
  'object', 'embed', 'iframe', 'col', 'colgroup', 'del', 'sdfield',
]);
/** Blocks that are removed when they hold nothing visible. */
const REMOVABLE_WHEN_BLANK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre']);
/** Blocks whose leading, trailing and repeated line breaks are trimmed. */
const BREAK_CONTAINERS = new Set(['p', 'li', 'td', 'th', 'blockquote', 'body']);

/** "Sommaire", "Table des matières", "Contents"…: the title above a table of contents. */
const TOC_TITLE = /^(sommaire|table des mati[eè]res|contents|table of contents|[íi]ndice|inhalt|inhaltsverzeichnis|indice|inhoud|inhoudsopgave)$/i;
/** Links of table-of-contents entries: Word/LibreOffice bookmarks, Google Docs heading ids. */
const TOC_LINK = /^#(_Toc|__RefHeading|heading=h\.)/i;

const isElement = (node: Node | null | undefined): node is Element => node?.nodeType === ELEMENT;
const tag = (node: Node): string => (isElement(node) ? node.localName.toLowerCase() : '');
const styleOf = (el: Element): string => el.getAttribute('style') ?? '';
const unwrap = (el: Element): void => el.replaceWith(...Array.from(el.childNodes));
const elements = (root: ParentNode, selector = '*'): Element[] => Array.from(root.querySelectorAll(selector));
const normalizeText = (text: string): string => text.replace(/[\s ​﻿]+/g, ' ').trim();

/** Nothing visible: no text, image, rule or table. */
function isBlank(node: Node): boolean {
  if (node.nodeType === TEXT) return normalizeText(node.textContent ?? '') === '';
  if (!isElement(node)) return true;
  if (node.matches('img, hr, table') || node.querySelector('img, hr, table')) return false;
  return normalizeText(node.textContent ?? '') === '';
}

/** Whitespace text and comments, which sit between Word's list paragraphs. */
const isFiller = (node: Node): boolean =>
  node.nodeType === COMMENT || (node.nodeType === TEXT && normalizeText(node.textContent ?? '') === '');

function walkComments(root: Node, visit: (comment: Comment) => void): void {
  const doc = root.ownerDocument ?? (root as Document);
  const walker = doc.createTreeWalker(root, 128 /* NodeFilter.SHOW_COMMENT */);
  const found: Comment[] = [];
  while (walker.nextNode()) found.push(walker.currentNode as Comment);
  found.forEach(visit);
}

// ─── Word's lists: paragraphs with an mso-list style and a marker ─────────────

interface WordListItem {
  el: Element;
  list: string;
  level: number;
  ordered: boolean;
  start: number;
}

const ORDERED_MARKER = /^\(?(\d+|[a-z]|[ivxlcdm]+)[.)]$|^\d+(\.\d+)+\.?$/i;
const MSO_LIST = /mso-list:\s*(l\d+)\s+level(\d+)/i;

/**
 * Removes the marker Word writes in front of a list paragraph (between
 * `<![if !supportLists]>` and `<![endif]>`, or a `mso-list:Ignore` span) and
 * returns its text: "1.", "2.1.", "a)", "·", "o", "§".
 */
function takeListMarker(el: Element): string {
  let marker = '';
  walkComments(el, (comment) => {
    if (marker || !/^\[if !supportLists\]$/i.test(comment.data.trim()) || !comment.parentNode) return;
    const collected: Node[] = [];
    let node = comment.nextSibling;
    while (node && !(node.nodeType === COMMENT && /^\[endif\]$/i.test((node as Comment).data.trim()))) {
      collected.push(node);
      node = node.nextSibling;
    }
    marker = normalizeText(collected.map((n) => n.textContent ?? '').join('')) || ' ';
    collected.forEach((n) => n.parentNode?.removeChild(n));
    node?.parentNode?.removeChild(node);
    comment.parentNode.removeChild(comment);
  });
  if (marker) return marker.trim();
  const ignored = elements(el, 'span').find((span) => /mso-list:\s*Ignore/i.test(styleOf(span)));
  if (!ignored) return '';
  marker = normalizeText(ignored.textContent ?? '');
  const parent = ignored.parentElement;
  ignored.remove();
  if (parent && parent !== el && tag(parent) === 'span' && isBlank(parent)) parent.remove();
  return marker;
}

function convertWordLists(body: HTMLElement): void {
  const doc = body.ownerDocument;
  const items = new Map<Element, WordListItem>();
  for (const el of elements(body, '[style*="mso-list"]')) {
    const match = MSO_LIST.exec(styleOf(el));
    if (!match || /mso-list:\s*Ignore/i.test(styleOf(el))) continue;
    const marker = takeListMarker(el);
    const ordered = ORDERED_MARKER.test(marker);
    if (HEADING_TAGS.has(tag(el))) {
      // A numbered heading keeps its number as text: "2.1. Utilisateurs".
      if (ordered) el.insertBefore(doc.createTextNode(`${marker} `), el.firstChild);
      continue;
    }
    const start = /^\d+[.)]$/.test(marker) ? parseInt(marker, 10) : 1;
    items.set(el, { el, list: match[1], level: parseInt(match[2], 10), ordered, start });
  }

  const done = new Set<Element>();
  for (const item of items.values()) {
    if (done.has(item.el)) continue;
    // The run of list paragraphs this one starts.
    const group: WordListItem[] = [item];
    let next = item.el.nextSibling;
    while (next) {
      if (isFiller(next)) {
        next = next.nextSibling;
        continue;
      }
      const following = isElement(next) ? items.get(next) : undefined;
      if (!following || (following.level === 1 && following.list !== item.list)) break;
      group.push(following);
      next = next.nextSibling;
    }
    group.forEach((g) => done.add(g.el));
    item.el.before(buildList(doc, group));
    group.forEach((g) => g.el.remove());
  }
}

function buildList(doc: Document, group: WordListItem[]): Element {
  const newList = (item: WordListItem): Element => {
    const list = doc.createElement(item.ordered ? 'ol' : 'ul');
    if (item.ordered && item.start > 1) list.setAttribute('start', String(item.start));
    return list;
  };
  const root = newList(group[0]);
  const stack: { list: Element; level: number }[] = [{ list: root, level: group[0].level }];
  for (const item of group) {
    while (stack.length > 1 && stack[stack.length - 1].level > item.level) stack.pop();
    let top = stack[stack.length - 1];
    if (item.level > top.level) {
      const nested = newList(item);
      let parentItem = top.list.lastElementChild;
      if (!parentItem) parentItem = top.list.appendChild(doc.createElement('li'));
      parentItem.appendChild(nested);
      top = { list: nested, level: item.level };
      stack.push(top);
    }
    const li = doc.createElement('li');
    const p = doc.createElement('p');
    p.append(...Array.from(item.el.childNodes));
    li.appendChild(p);
    top.list.appendChild(li);
  }
  return root;
}

// ─── Headings inside numbered lists (LibreOffice, Google Docs) ────────────────

/** The child of `ancestor` on the path down to `node`. */
function childOnPath(ancestor: Element, node: Node): Node {
  let current: Node = node;
  while (current.parentNode && current.parentNode !== ancestor) current = current.parentNode;
  return current;
}

/**
 * Numbers the headings an ordered list holds (LibreOffice writes Word's
 * heading numbering as `<ol start="2"><li><h1>`, and a sub-heading as
 * `<ol><ol start="2"><li><h2>` with the parent's counter missing, so the
 * counters run through the document), then lifts every heading out of its
 * list. The schema holds no heading in a list item: left there, it gives an
 * empty numbered item and a heading without its number.
 */
function liftListHeadings(body: HTMLElement): void {
  const doc = body.ownerDocument;
  const counters: number[] = [];
  for (const heading of elements(body, 'h1, h2, h3, h4, h5, h6')) {
    const chain: Element[] = [];
    for (let el = heading.parentElement; el && el !== body; el = el.parentElement) {
      if (LIST_TAGS.has(tag(el))) chain.unshift(el);
    }
    if (!chain.length || chain.some((list) => tag(list) === 'ul')) continue;
    const numbers = chain.map((list, depth) => {
      const child = childOnPath(list, heading);
      if (tag(child) !== 'li') return counters[depth] ?? 1;
      const li = child as Element;
      const value = parseInt(li.getAttribute('value') ?? '', 10);
      if (!Number.isNaN(value)) return value;
      const start = parseInt(list.getAttribute('start') ?? '1', 10) || 1;
      return start + Array.from(list.children).filter((c) => tag(c) === 'li').indexOf(li);
    });
    counters.length = 0;
    counters.push(...numbers);
    heading.insertBefore(doc.createTextNode(`${numbers.join('.')}. `), heading.firstChild);
  }

  const outermost = elements(body, 'ol, ul').filter(
    (list) => list.querySelector('h1, h2, h3, h4, h5, h6') && !list.parentElement?.closest('ol, ul'),
  );
  for (const list of outermost) list.replaceWith(...flattenList(doc, list));

  // A list right inside a list (Google Docs, LibreOffice) belongs to the item above it.
  for (const list of elements(body, 'ol > ol, ol > ul, ul > ol, ul > ul')) {
    let previous = list.previousElementSibling;
    if (tag(previous ?? list) !== 'li') {
      previous = doc.createElement('li');
      list.before(previous);
    }
    previous!.appendChild(list);
  }
}

function flattenList(doc: Document, list: Element): Node[] {
  const out: Node[] = [];
  let pending: Element | null = null;
  let index = 0;
  const start = parseInt(list.getAttribute('start') ?? '1', 10) || 1;
  const flush = () => {
    if (pending) out.push(pending);
    pending = null;
  };
  for (const child of Array.from(list.childNodes)) {
    const name = tag(child);
    if (name === 'li') {
      const li = child as Element;
      if (!li.querySelector('h1, h2, h3, h4, h5, h6')) {
        if (!pending) {
          pending = list.cloneNode(false) as Element;
          if (tag(list) === 'ol' && start + index > 1) pending.setAttribute('start', String(start + index));
        }
        pending.appendChild(li);
      } else {
        flush();
        for (const part of Array.from(li.childNodes)) {
          if (LIST_TAGS.has(tag(part))) out.push(...flattenList(doc, part as Element));
          else if (isElement(part)) out.push(part);
          else if (!isBlank(part)) {
            const p = doc.createElement('p');
            p.appendChild(part);
            out.push(p);
          }
        }
      }
      index += 1;
    } else if (LIST_TAGS.has(name)) {
      flush();
      out.push(...flattenList(doc, child as Element));
    }
  }
  flush();
  return out;
}

// ─── Table of contents ────────────────────────────────────────────────────────

/**
 * Drops the table of contents: Word's `MsoToc*` paragraphs, and any paragraph
 * made only of links to heading bookmarks (`#_Toc…`) and a page number
 * (LibreOffice, Word without the classes, Google Docs), and the "Sommaire" /
 * "Contents" title above it. The page's headings are the outline on the site.
 */
function removeTableOfContents(body: HTMLElement): void {
  const lines = elements(body, 'p, li, div').filter((el) => {
    if (/(^|\s)MsoToc/i.test(el.getAttribute('class') ?? '')) return true;
    if (tag(el) === 'div' && el.querySelector('p, li, div')) return false;
    const links = elements(el, 'a[href]').filter((a) => TOC_LINK.test(a.getAttribute('href') ?? ''));
    if (!links.length) return false;
    // A page number after a tab (the dotted leader), or nothing but the links.
    if (/\t[\s.\u00a0]*\d+\s*$/.test(el.textContent ?? '')) return true;
    const clone = el.cloneNode(true) as Element;
    elements(clone, 'a[href]')
      .filter((a) => TOC_LINK.test(a.getAttribute('href') ?? ''))
      .forEach((a) => a.remove());
    return /^\d*$/.test(normalizeText(clone.textContent ?? ''));
  });
  if (!lines.length) return;

  // The title: the first non-empty block before the first entry.
  let anchor: Element = lines[0];
  while (!anchor.previousElementSibling && anchor.parentElement && anchor.parentElement !== body) {
    anchor = anchor.parentElement;
  }
  for (let prev = anchor.previousElementSibling; prev; prev = prev.previousElementSibling) {
    if (isBlank(prev)) continue;
    if (TOC_TITLE.test(normalizeText(prev.textContent ?? '').replace(/\s*:$/, ''))) prev.remove();
    break;
  }
  lines.forEach((line) => line.remove());
}

// ─── Inline formatting kept in styles (Google Docs, some Word spans) ──────────

function styleToMarks(body: HTMLElement): void {
  const doc = body.ownerDocument;
  for (const el of elements(body, 'b, strong')) {
    if (/(^|;)\s*font-weight\s*:\s*(normal|[1-4]00)/i.test(styleOf(el))) unwrap(el);
  }
  for (const el of elements(body, 'i, em')) {
    if (/(^|;)\s*font-style\s*:\s*normal/i.test(styleOf(el))) unwrap(el);
  }
  for (const el of elements(body, 'span, font')) {
    const style = styleOf(el);
    if (!style) continue;
    const wraps: string[] = [];
    if (/(^|;)\s*font-weight\s*:\s*(bold|bolder|[6-9]00)/i.test(style) && !el.closest('b, strong, h1, h2, h3, h4, h5, h6, th')) wraps.push('strong');
    if (/(^|;)\s*font-style\s*:\s*(italic|oblique)/i.test(style) && !el.closest('i, em')) wraps.push('em');
    if (/(^|;)\s*text-decoration[a-z-]*\s*:[^;]*underline/i.test(style) && !el.closest('u')) wraps.push('u');
    if (/(^|;)\s*text-decoration[a-z-]*\s*:[^;]*line-through/i.test(style) && !el.closest('s, strike')) wraps.push('s');
    for (const name of wraps) {
      const wrapper = doc.createElement(name);
      wrapper.append(...Array.from(el.childNodes));
      el.appendChild(wrapper);
    }
  }
}

// ─── Tables ───────────────────────────────────────────────────────────────────

/** A first row of `<th>`, or of cells whose text is all bold, is the header row. */
function markHeaderRows(body: HTMLElement): void {
  const doc = body.ownerDocument;
  for (const table of elements(body, 'table')) {
    const firstRow = table.querySelector('tr');
    if (!firstRow || firstRow.closest('table') !== table) continue;
    const cells = Array.from(firstRow.children).filter((c) => tag(c) === 'td' || tag(c) === 'th');
    const filled = cells.filter((cell) => !isBlank(cell));
    if (!filled.length) continue;
    const allBold = filled.every((cell) => {
      if (tag(cell) === 'th') return true;
      const clone = cell.cloneNode(true) as Element;
      elements(clone, 'b, strong').forEach((b) => b.remove());
      return normalizeText(clone.textContent ?? '') === '';
    });
    if (!allBold) continue;
    for (const cell of cells) {
      if (tag(cell) === 'th') continue;
      const th = doc.createElement('th');
      for (const attr of ['colspan', 'rowspan']) {
        const value = cell.getAttribute(attr);
        if (value) th.setAttribute(attr, value);
      }
      th.append(...Array.from(cell.childNodes));
      // A header cell is bold already.
      elements(th, 'b, strong').forEach(unwrap);
      cell.replaceWith(th);
    }
  }
}

// ─── Elements and attributes ──────────────────────────────────────────────────

/**
 * Images kept: a public web address. Word gives `file://` paths to its
 * temporary folder, LibreOffice embedded `data:` (refused by the editor and
 * the site), Google Docs short-lived signed links to the private document.
 */
const keepsImage = (src: string | null): boolean => {
  const url = src?.trim() ?? '';
  return /^https?:\/\//i.test(url) && !/^https?:\/\/[^/]*googleusercontent\.com\/docs/i.test(url);
};

function filterAttributes(el: Element): void {
  const name = tag(el);
  const keep: Record<string, string> = {};
  if (name === 'a') {
    const href = safeHref(el.getAttribute('href'));
    if (href) keep.href = href;
  } else if (name === 'img') {
    keep.src = el.getAttribute('src') ?? '';
    const alt = el.getAttribute('alt');
    if (alt) keep.alt = alt;
  } else if (name === 'td' || name === 'th') {
    for (const attr of ['colspan', 'rowspan']) {
      const value = parseInt(el.getAttribute(attr) ?? '', 10);
      if (value > 1) keep[attr] = String(value);
    }
  } else if (name === 'ol') {
    const start = parseInt(el.getAttribute('start') ?? '', 10);
    if (start > 1) keep.start = String(start);
  }
  for (const attr of Array.from(el.attributes)) el.removeAttribute(attr.name);
  for (const [attr, value] of Object.entries(keep)) el.setAttribute(attr, value);
}

/** Removes or unwraps everything outside the kept elements; returns the images removed. */
function normalizeElements(body: HTMLElement): number {
  let droppedImages = 0;
  for (const el of elements(body)) {
    if (!el.isConnected) continue;
    const name = tag(el);
    // Word's namespaced tags: o:p (an empty paragraph's &nbsp;), VML shapes,
    // smart tags (st1:place), content controls (w:sdt).
    if (name.includes(':')) {
      if (name.startsWith('o:') || name.startsWith('v:')) el.remove();
      else unwrap(el);
      continue;
    }
    if (DROPPED_TAGS.has(name)) {
      el.remove();
      continue;
    }
    if (name === 'img') {
      if (!keepsImage(el.getAttribute('src'))) {
        droppedImages += 1;
        el.remove();
      }
      continue;
    }
    if (name === 'a' && !safeHref(el.getAttribute('href'))) {
      // Bookmarks (<a name>), links to them (#_Toc, #_Ref, #_ftn), file:// links.
      unwrap(el);
      continue;
    }
    if (!KEPT_TAGS.has(name)) unwrap(el);
  }
  for (const el of elements(body)) filterAttributes(el);
  return droppedImages;
}

// ─── Spacing: empty paragraphs and line breaks ────────────────────────────────

function collapseBreaks(body: HTMLElement): void {
  for (const heading of elements(body, 'h1, h2, h3, h4, h5, h6')) {
    for (const br of elements(heading, 'br')) br.replaceWith(heading.ownerDocument.createTextNode(' '));
  }
  for (const block of [body, ...elements(body)]) {
    if (!BREAK_CONTAINERS.has(tag(block))) continue;
    const children = Array.from(block.childNodes).filter((n) => !isFiller(n));
    // Leading and trailing breaks, and a break right after another.
    let previousWasBreak = true;
    for (const child of children) {
      const isBreak = tag(child) === 'br';
      if (isBreak && (previousWasBreak || block === body)) (child as Element).remove();
      previousWasBreak = isBreak;
    }
    const remaining = Array.from(block.childNodes).filter((n) => !isFiller(n));
    for (let i = remaining.length - 1; i >= 0 && tag(remaining[i]) === 'br'; i -= 1) (remaining[i] as Element).remove();
  }
}

function removeBlankBlocks(body: HTMLElement): void {
  let changed = true;
  while (changed) {
    changed = false;
    for (const el of elements(body)) {
      const name = tag(el);
      const blank =
        (REMOVABLE_WHEN_BLANK.has(name) && isBlank(el)) ||
        (LIST_TAGS.has(name) && !Array.from(el.children).some((c) => tag(c) === 'li')) ||
        (name === 'table' && !el.querySelector('img') && normalizeText(el.textContent ?? '') === '') ||
        // An empty mark (not one holding the space between two words).
        (['strong', 'b', 'em', 'i', 'u', 's', 'strike', 'a', 'code'].includes(name) && el.textContent === '' && !el.querySelector('br, img'));
      if (blank && el.isConnected) {
        el.remove();
        changed = true;
      }
    }
  }
}

function shiftHeadings(body: HTMLElement, allowed: readonly number[] | undefined): void {
  const levels = [...(allowed ?? [])].filter((l) => l >= 1 && l <= 6).sort((a, b) => a - b);
  const headings = elements(body, 'h1, h2, h3, h4, h5, h6');
  if (!levels.length || !headings.length) return;
  const level = (el: Element) => parseInt(tag(el).slice(1), 10);
  const shift = Math.max(0, levels[0] - Math.min(...headings.map(level)));
  for (const heading of headings) {
    const wanted = level(heading) + shift;
    const target = levels.find((l) => l >= wanted) ?? levels[levels.length - 1];
    if (target === level(heading)) continue;
    const replacement = body.ownerDocument.createElement(`h${target}`);
    replacement.append(...Array.from(heading.childNodes));
    heading.replaceWith(replacement);
  }
}

/**
 * Cleans HTML pasted from Word, LibreOffice or Google Docs (see the module
 * comment); anything else is returned as is. `droppedImages` counts the
 * images left out (Word gives local files or embedded data, which neither the
 * editor nor the site keep), so the editor can tell the user to upload them.
 */
export function cleanWordHtml(html: string, options: CleanWordHtmlOptions = {}): PasteCleanup {
  if (!isOfficeHtml(html)) return { html, droppedImages: 0 };
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const body = doc.body;

  // Page chrome: LibreOffice's header and footer, Word's, and Word comments.
  elements(body, 'div[title="header"], div[title="footer"], .msocomtxt, .msocomoff, a.msocomanchor, .MsoCommentReference').forEach((el) => el.remove());
  elements(body, '[style*="mso-element"]')
    .filter((el) => /mso-element:\s*(header|footer|comment-list|comment)\b/i.test(styleOf(el)))
    .forEach((el) => el.remove());

  convertWordLists(body);
  // Conditional comments are gone with every other comment; the content
  // between `<![if !…]>` and `<![endif]>` is what non-Word readers show, kept.
  walkComments(body, (comment) => comment.remove());
  removeTableOfContents(body);
  styleToMarks(body);
  liftListHeadings(body);
  const droppedImages = normalizeElements(body);
  markHeaderRows(body);
  collapseBreaks(body);
  removeBlankBlocks(body);
  // The editor's image is a block: a paragraph holding only images would
  // leave an empty paragraph next to each.
  for (const p of elements(body, 'p')) {
    if (p.querySelector('img') && normalizeText(p.textContent ?? '') === '') p.replaceWith(...elements(p, 'img'));
  }
  shiftHeadings(body, options.headingLevels);

  return { html: body.innerHTML.replace(/\n\s*\n/g, '\n').trim(), droppedImages };
}
