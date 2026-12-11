/**
 * What a file is, read from its first bytes, never from its name or the
 * browser's Content-Type. Pure (no relative imports): unit tested in
 * sniff.test.ts.
 *
 * Executables, scripts, HTML, SVG and anything unrecognized are refused,
 * whatever a form accepts. Recognized: PDF, PNG, JPEG, GIF, WebP, HEIC/HEIF,
 * Office Open XML (docx, xlsx, pptx), OpenDocument (odt, ods, odp), legacy
 * Office (doc, xls, ppt: by the name's extension once the OLE2 signature
 * matched), RTF, ZIP and text (txt, csv, md, by extension; UTF-8 or
 * single-byte).
 */
import { inflateRawSync } from 'node:zlib';

export interface Sniffed {
  /** The MIME type to store and serve. */
  mime: string;
  /** Why the file is refused, whatever the form accepts. */
  refused?: 'executable' | 'script' | 'markup' | 'unknown';
}

const starts = (bytes: Uint8Array, signature: number[], offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte);
const ascii = (bytes: Uint8Array, from: number, to: number) => Buffer.from(bytes.subarray(from, Math.min(to, bytes.length))).toString('latin1');
const extension = (name: string) => (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] ?? '').toLowerCase();

const OLE: Record<string, string> = {
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
};
const TEXT: Record<string, string> = { txt: 'text/plain', csv: 'text/csv', md: 'text/markdown' };

/** Names of the entries of a ZIP's central directory (no extraction). */
export function zipEntries(bytes: Uint8Array, max = 2000): string[] {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End of central directory: the last PK\5\6 in the final 64 KB.
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65_557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return [];
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  const names: string[] = [];
  for (let n = 0; n < Math.min(count, max) && offset + 46 <= buffer.length; n++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extra = buffer.readUInt16LE(offset + 30);
    const comment = buffer.readUInt16LE(offset + 32);
    names.push(buffer.toString('utf8', offset + 46, offset + 46 + nameLength));
    offset += 46 + nameLength + extra + comment;
  }
  return names;
}

/** The `mimetype` entry of an OpenDocument file (stored first, uncompressed by the spec). */
function odfMimetype(bytes: Uint8Array): string | null {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buffer.length < 30 || buffer.readUInt32LE(0) !== 0x04034b50) return null;
  const method = buffer.readUInt16LE(8);
  const size = buffer.readUInt32LE(18);
  const nameLength = buffer.readUInt16LE(26);
  const extra = buffer.readUInt16LE(28);
  if (buffer.toString('latin1', 30, 30 + nameLength) !== 'mimetype') return null;
  const data = buffer.subarray(30 + nameLength + extra, 30 + nameLength + extra + Math.min(size || 200, 200));
  try {
    return (method === 8 ? inflateRawSync(data) : data).toString('latin1').trim();
  } catch {
    return null;
  }
}

/** UTF-8 text, or single-byte text (Windows-1252 / Latin-1 CSV exports): no NUL, no control characters but tab, CR, LF, FF. */
function isText(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, 64 * 1024);
  if (sample.includes(0)) return false;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(sample.length < bytes.length ? trimPartial(sample) : sample);
  } catch {
    text = Buffer.from(sample).toString('latin1');
  }
  return !/[\u0001-\u0008\u000b\u000e-\u001f\u007f]/.test(text);
}

/** Drops a UTF-8 sequence cut at the end of a sample. */
function trimPartial(sample: Uint8Array): Uint8Array {
  let end = sample.length;
  for (let back = 1; back <= 3 && end - back >= 0; back++) {
    const byte = sample[end - back];
    if ((byte & 0xc0) === 0xc0) return sample.subarray(0, end - back);
    if ((byte & 0x80) === 0) break;
  }
  return sample;
}

/** The whole file (or at least its first and last 64 KB for ZIP-based formats). */
export function sniff(bytes: Uint8Array, name = ''): Sniffed {
  const ext = extension(name);
  // Executables: Windows PE, ELF, Mach-O (and universal), Java class, WebAssembly.
  if (
    starts(bytes, [0x4d, 0x5a]) ||
    starts(bytes, [0x7f, 0x45, 0x4c, 0x46]) ||
    starts(bytes, [0xfe, 0xed, 0xfa, 0xce]) ||
    starts(bytes, [0xfe, 0xed, 0xfa, 0xcf]) ||
    starts(bytes, [0xce, 0xfa, 0xed, 0xfe]) ||
    starts(bytes, [0xcf, 0xfa, 0xed, 0xfe]) ||
    starts(bytes, [0xca, 0xfe, 0xba, 0xbe]) ||
    starts(bytes, [0x00, 0x61, 0x73, 0x6d])
  ) {
    return { mime: 'application/octet-stream', refused: 'executable' };
  }
  if (starts(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: 'application/pdf' };
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: 'image/png' };
  if (starts(bytes, [0xff, 0xd8, 0xff])) return { mime: 'image/jpeg' };
  if (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a') return { mime: 'image/gif' };
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return { mime: 'image/webp' };
  if (ascii(bytes, 4, 8) === 'ftyp') {
    const brand = ascii(bytes, 8, 12);
    if (['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx'].includes(brand)) return { mime: 'image/heic' };
    if (['mif1', 'msf1'].includes(brand)) return { mime: 'image/heif' };
    if (brand === 'avif') return { mime: 'image/avif' };
    return { mime: 'application/octet-stream', refused: 'unknown' };
  }
  if (starts(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return OLE[ext] ? { mime: OLE[ext] } : { mime: 'application/x-ole-storage', refused: 'unknown' };
  }
  if (ascii(bytes, 0, 5) === '{\\rtf') return { mime: 'application/rtf' };
  if (starts(bytes, [0x50, 0x4b, 0x03, 0x04]) || starts(bytes, [0x50, 0x4b, 0x05, 0x06])) {
    const odf = odfMimetype(bytes);
    if (odf && /^application\/vnd\.oasis\.opendocument\.[a-z.-]+$/.test(odf)) return { mime: odf };
    const entries = zipEntries(bytes);
    if (entries.some((entry) => /\.(exe|dll|bat|cmd|com|scr|msi|js|vbs|ps1|jar|sh|app\/)$/i.test(entry))) {
      return { mime: 'application/zip', refused: 'executable' };
    }
    if (entries.includes('[Content_Types].xml')) {
      if (entries.some((entry) => entry.startsWith('word/'))) return { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
      if (entries.some((entry) => entry.startsWith('xl/'))) return { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
      if (entries.some((entry) => entry.startsWith('ppt/'))) return { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
    }
    if (entries.some((entry) => entry === 'META-INF/MANIFEST.MF' || entry.endsWith('.class'))) return { mime: 'application/java-archive', refused: 'executable' };
    return { mime: 'application/zip' };
  }
  if (isText(bytes)) {
    const head = Buffer.from(bytes.subarray(0, 4096)).toString('utf8').replace(/^﻿/, '').trimStart().toLowerCase();
    if (head.startsWith('#!')) return { mime: 'text/x-shellscript', refused: 'script' };
    if (head.startsWith('<') && /<(svg|html|!doctype|script|\?xml|xml|body|head|iframe)\b/.test(head)) return { mime: 'text/html', refused: 'markup' };
    if (/<script\b|<svg\b|<html\b/.test(head)) return { mime: 'text/html', refused: 'markup' };
    return { mime: TEXT[ext] ?? 'text/plain' };
  }
  return { mime: 'application/octet-stream', refused: 'unknown' };
}

/** Whether `mime` is in a field's `accept` list (`image/*` wildcards; text/plain also fits text/csv's list for .csv names handled by sniff). */
export function accepts(accept: readonly string[] | undefined, mime: string): boolean {
  if (!accept || accept.length === 0) return true;
  return accept.some((pattern) => {
    const wanted = pattern.toLowerCase();
    if (wanted.endsWith('/*')) return mime.startsWith(wanted.slice(0, -1));
    if (wanted === 'image/heic' && mime === 'image/heif') return true;
    return wanted === mime;
  });
}

/** A file name safe to store and to put in a Content-Disposition (no path, no control characters, at most 200 characters). */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const clean = base.replace(/[\p{Cc}"<>|*?:]+/gu, '_').replace(/^\.+/, '').trim();
  if (!clean) return 'file';
  if (clean.length <= 200) return clean;
  const ext = extension(clean);
  return ext ? `${clean.slice(0, 199 - ext.length)}.${ext}` : clean.slice(0, 200);
}
