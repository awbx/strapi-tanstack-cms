import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';

import { JSDOM } from 'jsdom';

import { cleanWordHtml, isOfficeHtml } from './rich-text-paste.ts';

// The cleaner uses the global DOMParser, as in the browser.
const { window } = new JSDOM('');
before(() => {
  (globalThis as { DOMParser?: unknown }).DOMParser = window.DOMParser;
});

const fixture = (name: string) =>
  readFileSync(new URL(`../test-fixtures/word-paste/${name}.html`, import.meta.url), 'utf8');

const parse = (html: string) => new window.DOMParser().parseFromString(html, 'text/html').body;
const texts = (root: Element, selector: string) =>
  Array.from(root.querySelectorAll(selector)).map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim());
const directItems = (list: Element) => Array.from(list.children).filter((c) => c.localName === 'li');
const ownText = (li: Element) => (li.querySelector(':scope > p')?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** What any cleaned paste must not contain. */
function assertClean(body: Element) {
  const html = body.innerHTML;
  assert.doesNotMatch(html, /<!--|<o:p|mso-|class=|style=|lang=|<span|<font|<div/i);
  for (const el of Array.from(body.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6'))) {
    if (el.querySelector('img')) continue;
    assert.notEqual((el.textContent ?? '').replace(/[\s ]/g, ''), '', `empty <${el.localName}> left: ${el.outerHTML}`);
  }
  for (const heading of Array.from(body.querySelectorAll('h1, h2, h3, h4, h5, h6'))) {
    assert.equal(heading.closest('li'), null, `heading in a list item: ${heading.outerHTML}`);
  }
  assert.equal(body.querySelector('a[href^="#"], a[href^="file:"], a:not([href])'), null);
}

describe('isOfficeHtml', () => {
  it('recognises Word, LibreOffice and Google Docs clipboard HTML', () => {
    assert.ok(isOfficeHtml(fixture('word-lists')));
    assert.ok(isOfficeHtml(fixture('word-table')));
    assert.ok(isOfficeHtml(fixture('libreoffice-dat')));
    assert.ok(isOfficeHtml(fixture('google-docs')));
    assert.ok(isOfficeHtml('<p class=MsoNormal>Texte</p>'));
    assert.ok(isOfficeHtml('<p style="mso-list:l0 level1 lfo1">x</p>'));
  });

  it('leaves other HTML alone', () => {
    assert.equal(isOfficeHtml('<p>Hello <b>world</b></p><ul><li>one</li></ul>'), false);
    assert.equal(isOfficeHtml('<p class="lead">The Microsoft Office suite</p>'), false);
  });
});

describe('cleanWordHtml', () => {
  it('returns HTML that is not from an office suite unchanged', () => {
    const html = '<p>Intro</p><p></p><p><br></p><ol><li><h2>Kept as is</h2></li></ol><img src="data:image/png;base64,AAAA">';
    assert.deepEqual(cleanWordHtml(html), { html, droppedImages: 0 });
  });

  it("turns Word's list paragraphs into nested lists, bullets and numbers", () => {
    const { html, droppedImages } = cleanWordHtml(fixture('word-lists'));
    const body = parse(html);
    assertClean(body);
    assert.equal(droppedImages, 0);

    const [bullets, ...rest] = Array.from(body.querySelectorAll(':scope > ul'));
    assert.equal(rest.length, 0);
    assert.deepEqual(directItems(bullets).map(ownText), ['Les administrateurs de la plateforme', 'Les visiteurs à Benguerir']);
    const level2 = directItems(bullets)[0].querySelector(':scope > ul')!;
    assert.deepEqual(directItems(level2).map(ownText), ['Super administrateur', 'Éditeur']);
    const level3 = directItems(level2)[0].querySelector(':scope > ul')!;
    assert.deepEqual(directItems(level3).map(ownText), ['Accès complet']);

    const numbered = body.querySelector(':scope > ol')!;
    assert.deepEqual(directItems(numbered).map(ownText), [
      'Recette en préproduction',
      'Mise en production (voir la procédure)',
    ]);
    const sub = directItems(numbered)[0].querySelector(':scope > ol')!;
    assert.deepEqual(directItems(sub).map(ownText), ['Tests fonctionnels', 'Tests de charge']);

    // Markers are gone, formatting and real links stay.
    assert.doesNotMatch(body.textContent ?? '', /[·§]|^\s*o\s/m);
    assert.equal(body.querySelector('li b')?.textContent, 'administrateurs');
    assert.equal(body.querySelector('li i')?.textContent, 'préproduction');
    assert.deepEqual(
      Array.from(body.querySelectorAll('a')).map((a) => a.getAttribute('href')),
      ['https://www.um6p.ma/fr/procedures', 'mailto:support@example.org'],
    );
    // A link to a local file keeps its text.
    assert.match(body.textContent ?? '', /voir aussi l’annexe\./);
  });

  it('keeps footnotes as a marker and a paragraph at the end', () => {
    const body = parse(cleanWordHtml(fixture('word-lists')).html);
    assert.match(body.textContent ?? '', /mise en production\[1\]/);
    const last = Array.from(body.children).at(-1)!;
    assert.equal(last.localName, 'p');
    assert.equal(last.textContent?.trim(), '[1] Selon la procédure DOT en vigueur.');
  });

  it('keeps the numbers of numbered headings and drops the table of contents', () => {
    const body = parse(cleanWordHtml(fixture('word-headings-toc')).html);
    assertClean(body);
    assert.deepEqual(texts(body, 'h1, h2'), [
      '1. Contexte et objectif du projet',
      '2. Architecture fonctionnelle',
      '2.1. Utilisateurs',
    ]);
    assert.doesNotMatch(body.textContent ?? '', /Table des matières|TOC|PAGEREF/);
    // The cross-reference keeps its text, not its link.
    assert.match(body.textContent ?? '', /voir la section 2\.1\./);
    // The first block is the first heading: no leading empty paragraphs or page break.
    assert.equal(body.firstElementChild?.localName, 'h1');
  });

  it('counts the images it leaves out and keeps web images', () => {
    const { html, droppedImages } = cleanWordHtml(fixture('word-headings-toc'));
    // A file:// image (and its VML twin, counted once) and an embedded one.
    assert.equal(droppedImages, 2);
    const images = Array.from(parse(html).querySelectorAll('img'));
    assert.deepEqual(images.map((img) => [img.getAttribute('src'), img.getAttribute('alt')]), [
      ['https://cdn.example.org/uploads/logo.png', 'Logo'],
    ]);
    assert.equal(images[0].attributes.length, 2);
    // A block image, not one inside an otherwise empty paragraph.
    assert.equal(images[0].parentElement?.localName, 'body');
  });

  it('keeps table structure, a bold first row as header, and spans', () => {
    const body = parse(cleanWordHtml(fixture('word-table')).html);
    assertClean(body);
    const [servers, urls] = Array.from(body.querySelectorAll('table'));
    assert.deepEqual(texts(servers, 'tr:first-child > th'), ['Env', 'CPU', 'Stockage']);
    assert.equal(servers.querySelector('th:last-child')?.getAttribute('colspan'), '2');
    assert.equal(servers.querySelector('th b, th strong'), null);
    assert.equal(servers.querySelector('td')?.getAttribute('rowspan'), '2');
    assert.equal(servers.querySelectorAll('tr').length, 3);
    // No widths, borders or colours.
    for (const el of Array.from(servers.querySelectorAll('*'))) {
      for (const attr of Array.from(el.attributes)) assert.ok(['colspan', 'rowspan'].includes(attr.name), attr.name);
    }
    // A first row that is not bold stays a normal row.
    assert.equal(urls.querySelector('th'), null);
    assert.deepEqual(texts(urls, 'td'), ['Environnement', 'https://dev.example.org']);
  });

  it('cleans Google Docs HTML: style-only bold and italic, nested lists, heading links', () => {
    const { html, droppedImages } = cleanWordHtml(fixture('google-docs'));
    const body = parse(html);
    assertClean(body);
    assert.equal(body.querySelector('b'), null, 'the wrapping <b style="font-weight:normal"> is gone');
    assert.equal(body.querySelector('strong')?.textContent, 'Gras');
    assert.equal(body.querySelector('em')?.textContent, 'italique');
    const list = body.querySelector(':scope > ul')!;
    assert.deepEqual(directItems(list).map(ownText), ['Premier point']);
    assert.deepEqual(texts(directItems(list)[0], ':scope > ul > li'), ['Sous-point']);
    // The outline line linking to #heading=h.… is dropped, the heading stays.
    assert.deepEqual(texts(body, 'h1, h2'), ['Sommaire du projet', 'Contexte']);
    assert.equal(body.querySelectorAll(':scope > p').length, 1);
    // The signed link to the private document's image does not last.
    assert.equal(droppedImages, 1);
    assert.equal(body.querySelector('img'), null);
  });

  it('cleans the LibreOffice export of the DAT template', () => {
    const source = fixture('libreoffice-dat');
    const { html, droppedImages } = cleanWordHtml(source);
    const body = parse(html);
    assertClean(body);

    assert.deepEqual(texts(body, 'h1, h2'), [
      '1. Contexte et objectif du PROJET',
      '2. Architecture fonctionnelle',
      '2.1. Utilisateurs',
      '2.2. Fonctions principales',
      '2.3. Upgrade de la plateforme (versionning)',
      '2.4. Limitation de la plateforme',
      '3. Architecture Applicative',
      '3.1. Caractéristiques des serveurs par environnement',
      '3.2. Matrice de flux réseau',
      '3.3. Dimensionnement des applications',
      '3.4. Navigateurs compatibles',
      '3.5. Les URL des environnements',
      '4. Sécurité',
      '4.1. Authentification OAuth2.0',
      '4.2. Traçabilités',
      '4.3. Intégrité',
      '4.4. Confidentialité',
      '5. maintenance et support',
      '5.1. La matrice d’escalade',
      '5.2. Rôles et fonctionnalités',
      '6. Politique de sauvegarde / Restauration',
    ]);
    // Table of contents, its title, and the page header and footer are gone.
    assert.doesNotMatch(body.textContent ?? '', /SOMMAIRE|Page \d|UM6P_DAT_Template\.docx\s*$/);
    assert.equal(body.querySelectorAll('ol').length, 0, 'the heading numbering lists are gone');
    assert.ok(body.querySelectorAll('ul > li').length >= 8, 'bullet lists stay');
    assert.equal(body.querySelectorAll('table').length, 6);
    assert.equal(body.querySelectorAll('br').length, 0);
    // Only the content image is counted (the header's logos are page chrome).
    assert.equal(droppedImages, 1);
    // Far fewer paragraphs: the empty ones are gone.
    const before = (source.match(/<p[\s>]/g) ?? []).length;
    const after = body.querySelectorAll('p').length;
    assert.ok(after < before / 2, `${after} paragraphs left of ${before}`);
  });

  it('removes runs of empty paragraphs and line breaks, and trims the paste', () => {
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><body>
      <p class=MsoNormal><o:p>&nbsp;</o:p></p>
      <p class=MsoNormal><span lang=FR><br><br></span></p>
      <p class=MsoNormal>Un<br><br><br>deux<br></p>
      <p class=MsoNormal><o:p>&nbsp;</o:p></p><p class=MsoNormal>&nbsp;</p><p class=MsoNormal><b><o:p></o:p></b></p>
      <p class=MsoNormal>Trois <b> </b>quatre</p>
      <ul><li><p>&nbsp;</p></li><li>Point</li></ul>
      <p class=MsoNormal><o:p>&nbsp;</o:p></p>
    </body></html>`;
    const body = parse(cleanWordHtml(html).html);
    assertClean(body);
    assert.equal(body.innerHTML.replace(/\s*\n\s*/g, ''), '<p>Un<br>deux</p><p>Trois <b> </b>quatre</p><ul><li>Point</li></ul>');
  });

  it('moves heading levels into the levels the editor allows', () => {
    const html = fixture('word-headings-toc');
    const body = parse(cleanWordHtml(html, { headingLevels: [2, 3, 4] }).html);
    assert.deepEqual(
      Array.from(body.querySelectorAll('h1, h2, h3, h4')).map((h) => h.localName),
      ['h2', 'h2', 'h3'],
    );
    const capped = parse(
      cleanWordHtml('<p class=MsoNormal>x</p><h1>A</h1><h3>B</h3><h5>C</h5>', { headingLevels: [2, 3] }).html,
    );
    assert.deepEqual(Array.from(capped.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((h) => h.localName), ['h2', 'h3', 'h3']);
  });
});
