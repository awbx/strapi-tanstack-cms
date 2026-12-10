import { TtlLru } from './lru'

/**
 * An in-process cache of whole responses (status, headers, body), for the
 * page cache and the Strapi read cache. The caller decides what may be
 * stored and under which key; this keeps:
 *
 * - one producer per key: concurrent misses (a burst right after a purge)
 *   wait for the first one instead of each rendering or calling Strapi;
 * - the response streaming to the first caller while a copy is buffered;
 * - a generation, bumped by purge(): what a request started before a purge
 *   produces is served to it but never stored, so a render that read Strapi
 *   before an editor published cannot put the old version back.
 */
export interface StoredResponse {
  status: number
  statusText: string
  headers: [string, string][]
  body: Uint8Array
}

export interface ResponseCacheOptions {
  ttlMs: number
  maxEntries: number
  maxBytes: number
  /** A response larger than this is served but not stored. */
  maxEntryBytes?: number
  now?: () => number
}

export type CacheStatus = 'HIT' | 'MISS' | 'SKIP'

/* Not stored: recomputed, or meaningless once stored (fetch() has decoded the body). */
const UNSTORED_HEADERS = new Set(['content-length', 'content-encoding', 'transfer-encoding', 'connection', 'keep-alive', 'set-cookie', 'date', 'x-cache'])

export function toResponse(stored: StoredResponse, { head = false } = {}): Response {
  const headers = new Headers(stored.headers)
  // A fresh copy: a body's bytes are read by whoever gets it.
  return new Response(head ? null : stored.body.slice(), { status: stored.status, statusText: stored.statusText, headers })
}

function storedHeaders(headers: Headers): [string, string][] {
  const list: [string, string][] = []
  headers.forEach((value, name) => {
    if (!UNSTORED_HEADERS.has(name.toLowerCase())) list.push([name, value])
  })
  return list
}

/* Reads a stream to the end, or null past `limit` bytes or on error. */
async function readAll(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array | null> {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > limit) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
  } catch {
    return null
  }
  const body = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}

export class ResponseCache {
  readonly #lru: TtlLru<StoredResponse>
  readonly #inflight = new Map<string, Promise<StoredResponse | null>>()
  readonly #maxEntryBytes: number
  #generation = 0

  constructor(options: ResponseCacheOptions) {
    this.#lru = new TtlLru<StoredResponse>(options)
    this.#maxEntryBytes = options.maxEntryBytes ?? Math.min(options.maxBytes, 2 * 1024 * 1024)
  }

  get stats() {
    return { entries: this.#lru.size, bytes: this.#lru.bytes, generation: this.#generation }
  }

  /** Drops every entry; responses being produced now are not stored. */
  purge() {
    this.#lru.clear()
    this.#inflight.clear()
    this.#generation++
  }

  /**
   * The stored response for `key`, else `produce()`'s, stored when
   * `storable(response)` says so. HEAD reads a stored GET but never stores.
   */
  async serve(
    key: string,
    method: string,
    produce: () => Promise<Response>,
    storable: (response: Response) => boolean,
  ): Promise<{ response: Response; status: CacheStatus }> {
    const head = method === 'HEAD'
    const hit = this.#lru.get(key)
    if (hit) return { response: toResponse(hit, { head }), status: 'HIT' }

    const pending = this.#inflight.get(key)
    if (pending) {
      const shared = await pending
      if (shared) return { response: toResponse(shared, { head }), status: 'HIT' }
      // The first one could not be stored (an error page, too large): produce our own.
      return { response: await produce(), status: 'SKIP' }
    }
    if (head) return { response: await produce(), status: 'SKIP' }

    const generation = this.#generation
    let settle!: (stored: StoredResponse | null) => void
    const inflight = new Promise<StoredResponse | null>((resolve) => (settle = resolve))
    this.#inflight.set(key, inflight)
    const done = (stored: StoredResponse | null) => {
      if (this.#inflight.get(key) === inflight) this.#inflight.delete(key)
      if (stored && generation === this.#generation) this.#lru.set(key, stored, stored.body.byteLength)
      settle(stored)
    }

    let response: Response
    try {
      response = await produce()
    } catch (error) {
      done(null)
      throw error
    }
    if (!response.body || !storable(response)) {
      done(null)
      return { response, status: 'SKIP' }
    }

    const [toCaller, toCache] = response.body.tee()
    const meta = { status: response.status, statusText: response.statusText, headers: storedHeaders(response.headers) }
    void readAll(toCache, this.#maxEntryBytes).then((body) => done(body ? { ...meta, body } : null))
    return {
      response: new Response(toCaller, { status: response.status, statusText: response.statusText, headers: response.headers }),
      status: 'MISS',
    }
  }
}
