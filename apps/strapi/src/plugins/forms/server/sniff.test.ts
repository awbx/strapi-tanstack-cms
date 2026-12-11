import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deflateRawSync } from 'node:zlib';

import { accepts, downloadFileName, safeFileName, sniff, storedFileName, zipEntries } from './sniff.ts';

const bytes = (...parts: Array<string | number[]>) => Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'utf8') : Buffer.from(part))));

/** A minimal ZIP with the given entries (stored, or deflated for `deflate`). */
function zip(entries: Array<{ name: string; data: string; deflate?: boolean }>) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const raw = Buffer.from(entry.data);
    const data = entry.deflate ? deflateRawSync(raw) : raw;
    const name = Buffer.from(entry.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(entry.deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

describe('sniff', () => {
  it('recognizes documents and images by their bytes', () => {
    assert.equal(sniff(bytes('%PDF-1.7\n...'), 'cv.pdf').mime, 'application/pdf');
    assert.equal(sniff(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])).mime, 'image/png');
    assert.equal(sniff(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0])).mime, 'image/jpeg');
    assert.equal(sniff(bytes('GIF89a....')).mime, 'image/gif');
    assert.equal(sniff(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ')).mime, 'image/webp');
    assert.equal(sniff(bytes([0, 0, 0, 0x18], 'ftypheic', [0, 0, 0, 0])).mime, 'image/heic');
    assert.equal(sniff(bytes('{\\rtf1 hello}')).mime, 'application/rtf');
    assert.equal(sniff(bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]), 'old.doc').mime, 'application/msword');
    assert.equal(sniff(bytes('name,age\nAda,36\n'), 'list.csv').mime, 'text/csv');
    assert.equal(sniff(bytes('Héllo wörld'), 'notes.txt').mime, 'text/plain');
    assert.equal(sniff(Buffer.from('nom;ville\nZoé;Orléans\n', 'latin1'), 'export.csv').mime, 'text/csv');
  });

  it('recognizes Office and OpenDocument files inside ZIPs', () => {
    const docx = zip([{ name: '[Content_Types].xml', data: '<Types/>' }, { name: 'word/document.xml', data: '<w/>' }]);
    assert.deepEqual(zipEntries(docx), ['[Content_Types].xml', 'word/document.xml']);
    assert.equal(sniff(docx, 'cv.pdf').mime, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    const xlsx = zip([{ name: '[Content_Types].xml', data: '<Types/>' }, { name: 'xl/workbook.xml', data: '<w/>', deflate: true }]);
    assert.equal(sniff(xlsx).mime, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const odt = zip([{ name: 'mimetype', data: 'application/vnd.oasis.opendocument.text' }, { name: 'content.xml', data: '<x/>' }]);
    assert.equal(sniff(odt).mime, 'application/vnd.oasis.opendocument.text');
    assert.equal(sniff(zip([{ name: 'a.txt', data: 'x' }])).mime, 'application/zip');
  });

  it('refuses executables, scripts, markup and unknown binaries whatever the name', () => {
    assert.equal(sniff(bytes([0x4d, 0x5a, 0x90, 0x00]), 'cv.pdf').refused, 'executable');
    assert.equal(sniff(bytes([0x7f, 0x45, 0x4c, 0x46, 2, 1])).refused, 'executable');
    assert.equal(sniff(bytes([0xcf, 0xfa, 0xed, 0xfe, 7, 0])).refused, 'executable');
    assert.equal(sniff(zip([{ name: 'setup.exe', data: 'MZ' }])).refused, 'executable');
    assert.equal(sniff(zip([{ name: 'META-INF/MANIFEST.MF', data: 'x' }])).refused, 'executable');
    assert.equal(sniff(bytes('#!/bin/sh\nrm -rf /'), 'run.txt').refused, 'script');
    assert.equal(sniff(bytes('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'logo.png').refused, 'markup');
    assert.equal(sniff(bytes('\uFEFF  <!DOCTYPE html><html></html>'), 'page.txt').refused, 'markup');
    assert.equal(sniff(bytes('<?xml version="1.0"?><svg/>')).refused, 'markup');
    assert.equal(sniff(bytes('hello <script>x</script>')).refused, 'markup');
    assert.equal(sniff(bytes([0, 1, 2, 3, 0xff, 0xfe])).refused, 'unknown');
    assert.equal(sniff(bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]), 'macro.xlsm').refused, 'unknown');
  });

  it('matches accept lists', () => {
    assert.equal(accepts(['image/*'], 'image/png'), true);
    assert.equal(accepts(['image/*'], 'application/pdf'), false);
    assert.equal(accepts(['application/pdf'], 'application/pdf'), true);
    assert.equal(accepts(['image/heic'], 'image/heif'), true);
    assert.equal(accepts([], 'text/plain'), true);
  });

  it('makes names safe', () => {
    assert.equal(safeFileName('../../etc/passwd'), 'passwd');
    assert.equal(safeFileName('C:\\Users\\x\\cv "final".pdf'), 'cv _final_.pdf');
    assert.equal(safeFileName('.htaccess'), 'htaccess');
    assert.equal(safeFileName(''), 'file');
    assert.equal(safeFileName(`${'a'.repeat(300)}.pdf`).length, 200);
    assert.ok(safeFileName(`${'a'.repeat(300)}.pdf`).endsWith('.pdf'));
  });
});

describe('file names and hidden content', () => {
  const pdf = bytes('%PDF-1.7\n...');
  it('rewrites the extension from the type found, refuses one that names another type or runs', () => {
    assert.equal(storedFileName('my cv.pdf', 'application/pdf'), 'my cv.pdf');
    assert.equal(storedFileName('CV.PDF', 'application/pdf'), 'CV.pdf');
    assert.equal(storedFileName('cv', 'application/pdf'), 'cv.pdf');
    assert.equal(storedFileName('notes.v2', 'text/plain'), 'notes.v2.txt');
    assert.equal(storedFileName('photo.jpeg', 'image/jpeg'), 'photo.jpeg');
    assert.equal(storedFileName('cv.pdf.hta', 'application/pdf'), null, 'polyglot with a script extension');
    assert.equal(storedFileName('run.bat', 'text/plain'), null, 'a batch file is text');
    assert.equal(storedFileName('photo.png.html', 'image/png'), null);
    assert.equal(storedFileName('cv.png', 'application/pdf'), null, 'the name says another type');
    for (const ext of ['cmd', 'ps1', 'hta', 'js', 'vbs', 'lnk', 'iso', 'exe', 'msi', 'scr', 'jar', 'sh', 'docm']) {
      assert.equal(storedFileName(`x.${ext}`, 'text/plain'), null, ext);
    }
    assert.equal(downloadFileName('cv.pdf.hta', 'application/pdf'), 'cv_pdf_hta.pdf', 'older rows download with the type extension');
    assert.equal(sniff(pdf, 'cv.pdf.hta').mime, 'application/pdf');
  });

  it('finds markup anywhere in a text file, not only at the start', () => {
    const padded = `${'a,b,c\n'.repeat(2000)}<script>alert(1)</script>\n`;
    assert.ok(padded.length > 4096);
    assert.equal(sniff(bytes(padded), 'list.csv').refused, 'markup');
    assert.equal(sniff(bytes(`${'x'.repeat(70_000)}<svg onload=alert(1)>`), 'notes.txt').refused, 'markup');
    assert.equal(sniff(bytes('price < 10 and > 2\n'), 'notes.txt').refused, undefined);
  });

  it('refuses Office and OpenDocument files with macros', () => {
    const docm = zip([{ name: '[Content_Types].xml', data: '<Types/>' }, { name: 'word/document.xml', data: '<w/>' }, { name: 'word/vbaProject.bin', data: 'x' }]);
    assert.equal(sniff(docm, 'cv.docx').refused, 'macro');
    const xlsm = zip([{ name: '[Content_Types].xml', data: '<Types/>' }, { name: 'xl/vbaProject.bin', data: 'x' }]);
    assert.equal(sniff(xlsm, 'a.xlsx').refused, 'macro');
    const odt = zip([{ name: 'mimetype', data: 'application/vnd.oasis.opendocument.text' }, { name: 'Basic/Standard/Module1.xml', data: '<x/>' }]);
    assert.equal(sniff(odt, 'a.odt').refused, 'macro');
  });
});
