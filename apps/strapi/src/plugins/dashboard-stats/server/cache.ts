/**
 * In-memory cache of computed stats, per process: answers live `ttl`
 * milliseconds, and concurrent requests for the same key share one
 * computation. A failed computation is not kept.
 */
export function createCache(maxEntries = 200) {
  const entries = new Map<string, { expires: number; value: Promise<unknown> }>();

  return {
    get<T>(key: string, ttl: number, compute: () => Promise<T>): Promise<T> {
      const now = Date.now();
      const hit = entries.get(key);
      if (hit && hit.expires > now) return hit.value as Promise<T>;

      const value = compute();
      if (ttl > 0) {
        if (entries.size >= maxEntries) {
          for (const [k, entry] of entries) if (entry.expires <= now) entries.delete(k);
          if (entries.size >= maxEntries) entries.delete(entries.keys().next().value as string);
        }
        entries.set(key, { expires: now + ttl, value });
        value.catch(() => {
          if (entries.get(key)?.value === value) entries.delete(key);
        });
      }
      return value;
    },
    clear() {
      entries.clear();
    },
  };
}
