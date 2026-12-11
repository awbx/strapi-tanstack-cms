import { indexRedirects, type RedirectRule } from '@cms/shared/redirects'

import { strapiInternalUrl } from '@/lib/session/session.server'

/*
 * Strapi's redirect table (`GET /api/redirects/table`, public, compact), kept
 * in memory for a minute and dropped by POST /api/revalidate (purgeCaches),
 * which Strapi calls when a redirect or any content changes. Fetched without
 * the visitor's session. When Strapi cannot answer, the last table is kept
 * (no table before any: no redirect), and asked again sooner.
 *
 * On globalThis: the server entry and the revalidate route may be in
 * different chunks, and they must share one table.
 */
const TTL_MS = 60 * 1000
const RETRY_MS = 15 * 1000
const TIMEOUT_MS = 3 * 1000

type Table = ReadonlyMap<string, RedirectRule>

interface State {
  table: Table
  expires: number
  inflight?: Promise<Table>
  /** Bumped by a purge: a read started before it does not refill the cache. */
  generation: number
}

const KEY = Symbol.for('cms.redirects')
const EMPTY: Table = new Map()

function state(): State {
  const store = globalThis as typeof globalThis & { [KEY]?: State }
  store[KEY] ??= { table: EMPTY, expires: 0, generation: 0 }
  return store[KEY]
}

async function fetchTable(fetchImpl: typeof fetch): Promise<Table> {
  const response = await fetchImpl(`${strapiInternalUrl().replace(/\/+$/, '')}/api/redirects/table`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`GET /api/redirects/table answered ${response.status}`)
  const body = (await response.json()) as { data?: unknown }
  if (!Array.isArray(body?.data)) throw new Error('GET /api/redirects/table returned no list')
  return indexRedirects(body.data)
}

/** The redirect table, cached. */
export async function loadRedirects({ now = Date.now(), fetchImpl = fetch }: { now?: number; fetchImpl?: typeof fetch } = {}): Promise<Table> {
  const current = state()
  if (current.expires > now) return current.table
  if (current.inflight) return current.inflight
  const generation = current.generation
  const read = (async () => {
    try {
      const table = await fetchTable(fetchImpl)
      if (generation === current.generation) Object.assign(current, { table, expires: now + TTL_MS })
      return table
    } catch (error) {
      console.warn('[redirects] Could not read the redirects from Strapi:', error instanceof Error ? error.message : error)
      if (generation === current.generation) current.expires = now + RETRY_MS
      return current.table
    } finally {
      if (generation === current.generation) current.inflight = undefined
    }
  })()
  current.inflight = read
  return read
}

/** Drops the cached table: the next request reads it again (POST /api/revalidate). */
export function purgeRedirects() {
  const current = state()
  current.expires = 0
  current.generation += 1
  current.inflight = undefined
}

/** Tests only. */
export function resetRedirects() {
  const store = globalThis as typeof globalThis & { [KEY]?: State }
  delete store[KEY]
}
