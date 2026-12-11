/**
 * Redirects (Strapi's `redirect` collection type), the rules Strapi (which
 * validates and stores them) and the client (which applies them to requests)
 * must agree on: how a path is written, which paths can never be redirected,
 * and how a rule matches a request.
 *
 * - `from` is a site path: a leading slash, no trailing slash, no host, no
 *   query string (the visitor's query is passed on), may start with a
 *   language prefix (`/fr/...`). Matched exactly, case-sensitive.
 * - `to` is a site path (query and hash allowed) or an absolute http(s) URL;
 *   none for 410 (gone).
 *
 * Framework-free and unit-tested (redirects.test.ts).
 */

export const REDIRECT_TYPES = [301, 302, 410] as const;
export type RedirectType = (typeof REDIRECT_TYPES)[number];

/** One rule as the client reads it (`GET /api/redirects/table`). */
export interface RedirectRule {
  from: string;
  /** null for 410. */
  to: string | null;
  type: RedirectType;
}

export const isRedirectType = (value: unknown): value is RedirectType =>
  (REDIRECT_TYPES as readonly unknown[]).includes(typeof value === 'string' ? Number(value) : value);

/**
 * Paths the client never redirects (and Strapi refuses as `from`): the
 * client's API and server functions, built assets, Strapi's admin and media,
 * metrics, runtime config, robots, sitemap and favicon. Any path whose first
 * segment starts with `_` or `@` (framework and dev-server internals) too.
 */
export const RESERVED_REDIRECT_PATHS = [
  '/api',
  '/admin',
  '/assets',
  '/uploads',
  '/metrics',
  '/app-config',
  '/robots.txt',
  '/sitemap.xml',
  '/favicon.ico',
] as const;

export function isReservedRedirectPath(path: string): boolean {
  if (/^\/[_@]/.test(path)) return true;
  return RESERVED_REDIRECT_PATHS.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

const ABSOLUTE_URL = /^[a-z][a-z0-9+.-]*:/i;

function safeDecode(path: string): string {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

/**
 * A path as rules store and match it: leading slash, no repeated or trailing
 * slash (`/` stays `/`), percent-escapes decoded (`/caf%C3%A9` and `/café`
 * are one path).
 */
export function normalizePath(path: string): string {
  let value = safeDecode(path.trim()).replace(/\/{2,}/g, '/');
  if (!value.startsWith('/')) value = `/${value}`;
  if (value.length > 1) value = value.replace(/\/+$/, '');
  return value || '/';
}

/** Splits `?query` and `#hash` off a path. */
function splitPath(value: string): { path: string; query: string; hash: string } {
  const hashAt = value.indexOf('#');
  const hash = hashAt === -1 ? '' : value.slice(hashAt);
  const rest = hashAt === -1 ? value : value.slice(0, hashAt);
  const queryAt = rest.indexOf('?');
  return queryAt === -1 ? { path: rest, query: '', hash } : { path: rest.slice(0, queryAt), query: rest.slice(queryAt), hash };
}

/** `value` when the input is valid, else `error` (for the editor). */
export interface Normalized {
  ok: boolean;
  value: string;
  error: string;
}

const valid = (value: string): Normalized => ({ ok: true, value, error: '' });
const invalid = (error: string): Normalized => ({ ok: false, value: '', error });

/**
 * An editor's `from` as stored: `https://old.example.com/blog/` → `/blog`.
 * Refused: empty, a query string, a reserved path.
 */
export function normalizeRedirectFrom(input: unknown): Normalized {
  let value = typeof input === 'string' ? input.trim() : '';
  if (!value) return invalid('Enter the old path, e.g. /blog.');
  if (ABSOLUTE_URL.test(value) || value.startsWith('//')) {
    try {
      const url = new URL(value.startsWith('//') ? `http:${value}` : value);
      value = `${url.pathname}${url.search}${url.hash}`;
    } catch {
      return invalid('Enter a path such as /blog (the site host is left out).');
    }
  }
  const { path, query } = splitPath(value);
  if (query.length > 1) return invalid('Leave out the query string: a redirect matches the path, and the visitor’s query string is passed on.');
  const normalized = normalizePath(path);
  if (isReservedRedirectPath(normalized)) {
    return invalid(`${normalized} cannot be redirected: /api, /admin, /assets, /uploads and the other technical paths are left alone.`);
  }
  return valid(normalized);
}

/** An editor's `to` as stored: a normalized site path (query and hash kept) or an absolute http(s) URL. */
export function normalizeRedirectTo(input: unknown): Normalized {
  const value = typeof input === 'string' ? input.trim() : '';
  if (!value) return invalid('Enter where the old path goes: a path such as /articles, or a full URL.');
  if (ABSOLUTE_URL.test(value) || value.startsWith('//')) {
    try {
      const url = new URL(value.startsWith('//') ? `https:${value}` : value);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('scheme');
      return valid(url.toString());
    } catch {
      return invalid('Enter a path such as /articles, or a full http(s) URL.');
    }
  }
  const { path, query, hash } = splitPath(value);
  return valid(`${normalizePath(path)}${query.length > 1 ? query : ''}${hash.length > 1 ? hash : ''}`);
}

/** The site path a `to` points at, without query or hash; null for an absolute URL (another site, or not checked). */
export function redirectTargetPath(to: string | null | undefined): string | null {
  if (!to || !to.startsWith('/')) return null;
  return normalizePath(splitPath(to).path);
}

/** Whether `to` is a bare site path (no query or hash), so a chain through it can be collapsed. */
export function isBarePath(to: string | null | undefined): boolean {
  if (!to || !to.startsWith('/')) return false;
  const { query, hash } = splitPath(to);
  return !query && !hash;
}

// ─── Matching (the client) ─────────────────────────────────────────────────────

/** The rules by `from`, for lookups. Malformed rows (a hand-edited database) are skipped. */
export function indexRedirects(rules: readonly unknown[]): Map<string, RedirectRule> {
  const table = new Map<string, RedirectRule>();
  for (const item of rules) {
    if (!item || typeof item !== 'object') continue;
    const { from, to, type } = item as Record<string, unknown>;
    if (typeof from !== 'string' || !isRedirectType(type)) continue;
    const status = Number(type) as RedirectType;
    const target = typeof to === 'string' && to.trim() ? to.trim() : null;
    if (status !== 410 && !target) continue;
    const key = normalizePath(from);
    if (!table.has(key)) table.set(key, { from: key, to: status === 410 ? null : target, type: status });
  }
  return table;
}

/** The rule for a request path, if any. Reserved paths never match. */
export function findRedirect(table: ReadonlyMap<string, RedirectRule>, pathname: string): RedirectRule | undefined {
  if (!table.size) return undefined;
  const path = normalizePath(pathname);
  if (isReservedRedirectPath(path)) return undefined;
  return table.get(path);
}

/**
 * The Location for a rule's `to`, with the request's query string (`search`,
 * `?a=1` or empty) appended to the target's own; ASCII (percent-encoded), as
 * a header must be. A site path stays relative.
 */
export function redirectLocation(to: string, search = ''): string {
  const extra = search.replace(/^\?/, '');
  if (to.startsWith('/')) {
    const url = new URL(to, 'http://site.invalid');
    if (extra) url.search = url.search ? `${url.search}&${extra}` : `?${extra}`;
    return `${url.pathname}${url.search}${url.hash}`;
  }
  const url = new URL(to);
  if (extra) url.search = url.search ? `${url.search}&${extra}` : `?${extra}`;
  return url.toString();
}
