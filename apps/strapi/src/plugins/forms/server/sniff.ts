/**
 * What a file is, read from its first bytes, never from its name or the
 * browser's Content-Type. Pure (no relative imports): unit tested in
 * sniff.test.ts.
 *
 * Executables, scripts, HTML, SVG (anywhere in a text file), Office files
 * with macros and anything unrecognized are refused, whatever a form
 * accepts. The stored name gets the extension of the type found
 * (`storedFileName`): a name whose extension says something else
 * (`cv.pdf.hta`, `run.bat`, `photo.png.html`) is refused. Recognized: PDF, PNG, JPEG, GIF, WebP, HEIC/HEIF,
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
  refused?: 'executable' | 'script' | 'markup' | 'macro' | 'unknown';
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

/**
 * The whole file as text when it is UTF-8 or single-byte text (Windows-1252
 * / Latin-1 CSV exports): no NUL, no control characters but tab, CR, LF, FF.
 * Null otherwise.
 */
function asText(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = Buffer.from(bytes).toString('latin1');
  }
  return /[\u0001-\u0008\u000b\u000e-\u001f\u007f]/.test(text) ? null : text;
}

/** Markup a browser or viewer would run or render, anywhere in a text file. */
const MARKUP = /<\s*(script|svg|html|iframe|object|embed|body|head|meta|link|style|form|img|base|xml|xsl|math)\b|<\?xml|<!doctype|<!\[cdata\[/i;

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
    const entries = zipEntries(bytes);
    if (entries.some((entry) => /\.(exe|dll|bat|cmd|com|scr|msi|js|vbs|ps1|jar|sh|app\/)$/i.test(entry))) {
      return { mime: 'application/zip', refused: 'executable' };
    }
    // Macros: VBA in Office Open XML (a docm renamed docx…), Basic or scripts in OpenDocument.
    if (entries.some((entry) => /(^|\/)vbaProject\.bin$|(^|\/)vbaData\.xml$|^(Basic|Scripts)\//i.test(entry))) {
      return { mime: 'application/zip', refused: 'macro' };
    }
    if (odf && /^application\/vnd\.oasis\.opendocument\.[a-z.-]+$/.test(odf)) return { mime: odf };
    if (entries.includes('[Content_Types].xml')) {
      if (entries.some((entry) => entry.startsWith('word/'))) return { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
      if (entries.some((entry) => entry.startsWith('xl/'))) return { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
      if (entries.some((entry) => entry.startsWith('ppt/'))) return { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
    }
    if (entries.some((entry) => entry === 'META-INF/MANIFEST.MF' || entry.endsWith('.class'))) return { mime: 'application/java-archive', refused: 'executable' };
    return { mime: 'application/zip' };
  }
  const text = asText(bytes);
  if (text !== null) {
    if (text.replace(/^﻿/, '').trimStart().startsWith('#!')) return { mime: 'text/x-shellscript', refused: 'script' };
    if (MARKUP.test(text)) return { mime: 'text/html', refused: 'markup' };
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

/** The extensions of each type found, the first one the canonical. */
const EXTENSIONS: Record<string, string[]> = {
  'application/pdf': ['pdf'],
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg', 'jpe', 'jfif'],
  'image/gif': ['gif'],
  'image/webp': ['webp'],
  'image/heic': ['heic', 'heif'],
  'image/heif': ['heif', 'heic'],
  'image/avif': ['avif'],
  'application/msword': ['doc'],
  'application/vnd.ms-excel': ['xls'],
  'application/vnd.ms-powerpoint': ['ppt'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['pptx'],
  'application/vnd.oasis.opendocument.text': ['odt'],
  'application/vnd.oasis.opendocument.spreadsheet': ['ods'],
  'application/vnd.oasis.opendocument.presentation': ['odp'],
  'application/vnd.oasis.opendocument.graphics': ['odg'],
  'application/rtf': ['rtf'],
  'application/zip': ['zip'],
  'text/plain': ['txt', 'text', 'log'],
  'text/csv': ['csv'],
  'text/markdown': ['md', 'markdown'],
};

/** Extensions that run, open as a page or carry a macro: never on a stored name. */
export const DANGEROUS_EXTENSIONS = new Set(
  (
    'exe dll com cpl msi msp msc scr pif bat cmd ps1 psm1 psd1 ps1xml vbs vbe js jse mjs cjs wsf wsh wsc hta lnk url scf reg inf ' +
    'iso img vhd vhdx dmg app appx msix appinstaller jar class sh bash zsh csh ksh command run bin elf apk deb rpm ' +
    'html htm xhtml shtml mht mhtml svg svgz xml xsl xslt php phtml asp aspx jsp py pyc pl rb cgi ' +
    'docm dotm xlsm xltm xlam pptm potm ppam sldm chm gadget application desktop settingcontent-ms library-ms search-ms'
  ).split(' '),
);
const KNOWN_EXTENSIONS = new Set([...Object.values(EXTENSIONS).flat(), ...DANGEROUS_EXTENSIONS]);

/**
 * The name to store and to download a file of type `mime` under: its
 * extension is the type's (`cv` -> `cv.pdf`, `CV.PDF` -> `CV.pdf`,
 * `notes.v2` -> `notes.v2.txt`). Null when the name's extension names
 * another type or one that runs (`cv.pdf.hta`, `run.bat` as text,
 * `photo.png.html`): refused.
 */
export function storedFileName(name: string, mime: string): string | null {
  const clean = safeFileName(name);
  const allowed = EXTENSIONS[mime];
  const match = /^(.+)\.([A-Za-z0-9-]{1,20})$/.exec(clean);
  const ext = match?.[2].toLowerCase() ?? '';
  if (match && DANGEROUS_EXTENSIONS.has(ext)) return null;
  if (match && allowed?.includes(ext)) return `${match[1]}.${ext}`;
  if (match && KNOWN_EXTENSIONS.has(ext)) return null;
  return `${clean.slice(0, 190)}.${allowed?.[0] ?? 'bin'}`;
}

/** The name a stored file is downloaded under: always the type's extension, whatever an older row kept. */
export function downloadFileName(name: string, mime: string): string {
  return storedFileName(name, mime) ?? `${safeFileName(name).replace(/\./g, '_').slice(0, 190)}.${EXTENSIONS[mime]?.[0] ?? 'bin'}`;
}
