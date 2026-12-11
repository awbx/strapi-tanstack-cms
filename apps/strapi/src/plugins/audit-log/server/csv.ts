/**
 * CSV for the export. Pure (no relative imports): unit tested in csv.test.ts.
 */

/**
 * One CSV cell: quoted when needed, and a leading `=`, `+`, `-`, `@`, tab or
 * carriage return is prefixed with `'` so a spreadsheet does not run it as a
 * formula (a title is editor input).
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = Array.isArray(value) ? value.join(';') : value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Rows to CSV text (CRLF, as RFC 4180), header first. */
export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
