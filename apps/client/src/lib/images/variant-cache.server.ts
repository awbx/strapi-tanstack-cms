import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { TtlLru } from '@/lib/cache/lru'

/**
 * Where `/api/image` keeps the variants it made (README "Images"):
 *
 * - on disk, in IMAGE_CACHE_DIR (default: the OS temp dir), at most
 *   IMAGE_CACHE_MAX_MB (default 512); past it the least recently used files
 *   go first. Survives a restart of the process, not a new container (the
 *   first visitor after a deploy pays for each conversion again);
 * - in memory (64 MB) when the directory cannot be written (read-only file
 *   system).
 *
 * A variant never changes (its key holds the file's version), so nothing is
 * purged on publish.
 */
export interface VariantCache {
  get(key: string): Promise<Uint8Array | undefined>
  has(key: string): Promise<boolean>
  set(key: string, value: Uint8Array): Promise<void>
}

const KEY = /^[a-f0-9]{32}$/

export function memoryVariantCache(maxBytes = 64 * 1024 * 1024): VariantCache {
  const lru = new TtlLru<Uint8Array>({ maxEntries: 10_000, maxBytes, ttlMs: 7 * 24 * 60 * 60 * 1000 })
  return {
    get: async (key) => lru.get(key),
    has: async (key) => lru.get(key) !== undefined,
    set: async (key, value) => {
      lru.set(key, value, value.byteLength)
    },
  }
}

/** The disk cache in `dir`, or null when `dir` cannot be created or written. */
export async function diskVariantCache(dir: string, maxBytes: number): Promise<VariantCache | null> {
  try {
    await mkdir(dir, { recursive: true })
    const probe = join(dir, '.probe')
    await writeFile(probe, '')
    await unlink(probe)
  } catch {
    return null
  }

  // Name -> size, least recently used first (Map order), loaded once.
  const index = new Map<string, number>()
  let total = 0
  const entries = await readdir(dir).catch(() => [] as string[])
  const known: { name: string; size: number; time: number }[] = []
  for (const name of entries) {
    if (!KEY.test(name)) continue
    const info = await stat(join(dir, name)).catch(() => null)
    if (info?.isFile()) known.push({ name, size: info.size, time: info.mtimeMs })
  }
  for (const entry of known.sort((a, b) => a.time - b.time)) {
    index.set(entry.name, entry.size)
    total += entry.size
  }

  const touch = (key: string) => {
    const size = index.get(key)
    if (size === undefined) return
    index.delete(key)
    index.set(key, size)
  }

  async function evict() {
    while (total > maxBytes && index.size > 0) {
      const [oldest, size] = index.entries().next().value as [string, number]
      index.delete(oldest)
      total -= size
      await unlink(join(dir, oldest)).catch(() => undefined)
    }
  }

  return {
    async get(key) {
      if (!KEY.test(key) || !index.has(key)) return undefined
      try {
        const bytes = await readFile(join(dir, key))
        touch(key)
        return new Uint8Array(bytes)
      } catch {
        total -= index.get(key) ?? 0
        index.delete(key)
        return undefined
      }
    },
    async has(key) {
      return KEY.test(key) && index.has(key)
    },
    async set(key, value) {
      if (!KEY.test(key) || value.byteLength > maxBytes) return
      // Written aside, then renamed: a reader never sees half a file.
      const temporary = join(dir, `${key}.${process.pid}.tmp`)
      try {
        await writeFile(temporary, value)
        await rename(temporary, join(dir, key))
      } catch {
        await unlink(temporary).catch(() => undefined)
        return
      }
      total += value.byteLength - (index.get(key) ?? 0)
      index.delete(key)
      index.set(key, value.byteLength)
      await evict()
    },
  }
}

function number(value: string | undefined, fallback: number) {
  if (value === undefined || value.trim() === '') return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
}

export async function variantCacheFromEnv(env: Record<string, string | undefined> = process.env): Promise<VariantCache> {
  const dir = env.IMAGE_CACHE_DIR || join(tmpdir(), 'cms-image-variants')
  const maxBytes = number(env.IMAGE_CACHE_MAX_MB, 512) * 1024 * 1024
  const disk = await diskVariantCache(dir, maxBytes)
  if (disk) return disk
  console.warn(`[image] ${dir} is not writable: variants cached in memory only`)
  return memoryVariantCache()
}
