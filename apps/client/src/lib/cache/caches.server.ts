import { createPageCache, type PageCache } from './page-cache'
import { createStrapiReadCache, type StrapiReadCache } from './strapi-read-cache'

/*
 * The process's caches, configured from the environment (README "Caching"):
 *
 * - PAGE_CACHE_TTL: seconds (default 60 in production, 0 = off elsewhere so
 *   `pnpm dev` always shows the latest content);
 * - PAGE_CACHE_MAX_ENTRIES (default 500) and PAGE_CACHE_MAX_MB (default 64),
 *   for each of the two caches.
 *
 * On globalThis: the server entry, the server routes and the `$api` module
 * may end up in different chunks, and they must share one instance.
 */
export interface Caches {
  pages: PageCache
  strapi: StrapiReadCache
}

function number(value: string | undefined, fallback: number) {
  if (value === undefined || value.trim() === '') return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
}

export function cacheSettings(env: Record<string, string | undefined> = process.env) {
  return {
    ttlSeconds: number(env.PAGE_CACHE_TTL, env.NODE_ENV === 'production' ? 60 : 0),
    maxEntries: number(env.PAGE_CACHE_MAX_ENTRIES, 500),
    maxBytes: number(env.PAGE_CACHE_MAX_MB, 64) * 1024 * 1024,
  }
}

const KEY = Symbol.for('cms.caches')

export function caches(): Caches {
  const store = globalThis as typeof globalThis & { [KEY]?: Caches }
  if (!store[KEY]) {
    const settings = cacheSettings()
    store[KEY] = { pages: createPageCache(settings), strapi: createStrapiReadCache(settings) }
  }
  return store[KEY]
}

/** Drops every cached page and Strapi read (POST /api/revalidate). */
export function purgeCaches() {
  const { pages, strapi } = caches()
  pages.purge()
  strapi.purge()
}
