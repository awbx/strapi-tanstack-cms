#!/usr/bin/env node
/**
 * `pnpm redirects:import <file.csv>`: creates redirects in bulk through
 * `POST /api/redirects` (README "Redirects"), one request per row, with the
 * same checks as the admin (normalized paths, no loops, chains collapsed).
 *
 * CSV with a header row: `from,to,type,note` (`to` empty for 410; `type`
 * 301, 302 or 410, default 301; `note` optional). Quoted fields may hold
 * commas.
 *
 * Env: STRAPI_URL (default http://localhost:1337) and STRAPI_API_TOKEN, an
 * API token (Settings > API Tokens) of type Custom with Redirect > create, or
 * Full access. Rows that fail are listed; the others are created.
 */
import { readFileSync } from 'node:fs';

const file = process.argv[2];
const url = (process.env.STRAPI_URL || 'http://localhost:1337').replace(/\/+$/, '');
const token = process.env.STRAPI_API_TOKEN;
if (!file || !token) {
  console.error('Usage: STRAPI_API_TOKEN=<token> [STRAPI_URL=<url>] pnpm redirects:import <file.csv>');
  process.exit(2);
}

/** RFC 4180-ish: quoted fields, doubled quotes, CRLF or LF. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  row.push(field);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

const [header, ...rows] = parseCsv(readFileSync(file, 'utf8').replace(/^﻿/, ''));
const columns = (header ?? []).map((name) => name.trim().toLowerCase());
if (!columns.includes('from')) {
  console.error('The first row must name the columns: from,to,type,note');
  process.exit(2);
}

let created = 0;
const failed = [];
for (const [index, values] of rows.entries()) {
  const row = Object.fromEntries(columns.map((name, i) => [name, (values[i] ?? '').trim()]));
  const data = { from: row.from, type: row.type || '301', ...(row.to && { to: row.to }), ...(row.note && { note: row.note }) };
  const response = await fetch(`${url}/api/redirects`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ data }),
  });
  if (response.ok) {
    created++;
    continue;
  }
  const body = await response.json().catch(() => null);
  failed.push(`line ${index + 2} (${row.from}): ${body?.error?.message ?? response.status}`);
}

console.log(`${created} redirect(s) created, ${failed.length} failed.`);
for (const line of failed) console.log(`  ${line}`);
process.exit(failed.length ? 1 : 0);
