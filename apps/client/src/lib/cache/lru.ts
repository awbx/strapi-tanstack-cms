/**
 * A bounded LRU map with a time to live: at most `maxEntries` entries and
 * `maxBytes` in total (each entry's `size`), the least recently used dropped
 * first. An expired entry is a miss and is dropped when read.
 */
export interface LruOptions {
  maxEntries: number
  maxBytes: number
  ttlMs: number
  now?: () => number
}

interface Slot<V> {
  value: V
  size: number
  expires: number
}

export class TtlLru<V> {
  readonly #map = new Map<string, Slot<V>>()
  readonly #options: Required<LruOptions>
  #bytes = 0

  constructor(options: LruOptions) {
    this.#options = { ...options, now: options.now ?? Date.now }
  }

  get size() {
    return this.#map.size
  }

  get bytes() {
    return this.#bytes
  }

  get(key: string): V | undefined {
    const slot = this.#map.get(key)
    if (!slot) return undefined
    if (slot.expires <= this.#options.now()) {
      this.delete(key)
      return undefined
    }
    // Most recently used last: Map keeps insertion order.
    this.#map.delete(key)
    this.#map.set(key, slot)
    return slot.value
  }

  /** Stores `value`; false (and nothing stored) when it alone exceeds maxBytes. */
  set(key: string, value: V, size: number): boolean {
    this.delete(key)
    if (size > this.#options.maxBytes || this.#options.maxEntries < 1) return false
    this.#map.set(key, { value, size, expires: this.#options.now() + this.#options.ttlMs })
    this.#bytes += size
    while (this.#map.size > this.#options.maxEntries || this.#bytes > this.#options.maxBytes) {
      const oldest = this.#map.keys().next().value
      if (oldest === undefined) break
      this.delete(oldest)
    }
    return true
  }

  delete(key: string) {
    const slot = this.#map.get(key)
    if (!slot) return false
    this.#bytes -= slot.size
    return this.#map.delete(key)
  }

  clear() {
    this.#map.clear()
    this.#bytes = 0
  }
}
