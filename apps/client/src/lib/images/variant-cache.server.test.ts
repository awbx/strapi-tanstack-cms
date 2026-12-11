import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { diskVariantCache } from './variant-cache.server'

const key = (n: number) => n.toString(16).padStart(32, '0')
const bytes = (size: number) => new Uint8Array(size).fill(7)

describe('diskVariantCache', () => {
  const dirs: string[] = []
  const tempDir = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cms-variants-test-'))
    dirs.push(dir)
    return dir
  }
  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
  })

  it('stores and reads variants, and finds them again after a restart', async () => {
    const dir = await tempDir()
    const cache = (await diskVariantCache(dir, 1024))!
    await cache.set(key(1), bytes(10))
    expect(await cache.get(key(1))).toEqual(bytes(10))
    expect(await cache.has(key(2))).toBe(false)

    const again = (await diskVariantCache(dir, 1024))!
    expect(await again.has(key(1))).toBe(true)
  })

  it('remembers when each variant was made, also after a restart', async () => {
    const dir = await tempDir()
    const cache = (await diskVariantCache(dir, 1024))!
    const made = Date.parse('2026-12-01T10:00:00Z')
    await cache.set(key(1), bytes(10), made)
    expect(await cache.storedAt(key(1))).toBe(made)
    expect(await cache.storedAt(key(2))).toBeUndefined()
    const again = (await diskVariantCache(dir, 1024))!
    expect(await again.storedAt(key(1))).toBe(made)
  })

  it('drops the least recently used files past its size', async () => {
    const dir = await tempDir()
    const cache = (await diskVariantCache(dir, 250))!
    await cache.set(key(1), bytes(100))
    await cache.set(key(2), bytes(100))
    await cache.get(key(1)) // key 2 is now the oldest
    await cache.set(key(3), bytes(100))
    expect(await cache.has(key(1))).toBe(true)
    expect(await cache.has(key(2))).toBe(false)
    expect(await cache.has(key(3))).toBe(true)
    expect((await readdir(dir)).sort()).toEqual([key(1), key(3)])
  })

  it('ignores keys that are not variant keys (no path in a key)', async () => {
    const dir = await tempDir()
    const cache = (await diskVariantCache(dir, 1024))!
    await cache.set('../escape', bytes(1))
    expect(await readdir(dir)).toEqual([])
  })

  it('is null when the directory cannot be written', async () => {
    // A path under a regular file fails at once everywhere (ENOTDIR); /proc
    // hangs on Linux CI instead of refusing.
    const file = join(await mkdtemp(join(tmpdir(), 'variant-cache-')), 'a-file')
    await writeFile(file, '')
    expect(await diskVariantCache(join(file, 'cache'), 1024)).toBeNull()
  })
})
