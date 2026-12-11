// @vitest-environment jsdom
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  applyTheme,
  createThemeStore,
  DARK_MEDIA_QUERY,
  parseThemeChoice,
  readThemeChoice,
  resolveTheme,
  syncThemeColor,
  THEME_COLORS,
  THEME_SCRIPT,
  THEME_STORAGE_KEY,
  writeThemeChoice,
  type ThemeEnvironment,
} from './theme'
import { themeMeta } from './meta'

/** A matchMedia result whose `matches` the test flips, firing `change`. */
function fakeMedia(initial: boolean) {
  const target = new EventTarget()
  const media = {
    matches: initial,
    addEventListener: vi.fn((type: string, fn: EventListener) => target.addEventListener(type, fn)),
    removeEventListener: vi.fn((type: string, fn: EventListener) => target.removeEventListener(type, fn)),
    set(dark: boolean) {
      media.matches = dark
      target.dispatchEvent(new Event('change'))
    },
  }
  return media
}

function env(systemDark = false) {
  const media = fakeMedia(systemDark)
  const environment: ThemeEnvironment = { storage: window.localStorage, media, document, events: window }
  return { media, environment }
}

/** What another tab's write looks like here: the storage changes, then the event arrives. */
function otherTabWrites(value: string | null) {
  if (value === null) window.localStorage.removeItem(THEME_STORAGE_KEY)
  else window.localStorage.setItem(THEME_STORAGE_KEY, value)
  window.dispatchEvent(new StorageEvent('storage', { key: THEME_STORAGE_KEY, newValue: value }))
}

const root = () => document.documentElement

beforeEach(() => {
  window.localStorage.clear()
  root().className = ''
  root().removeAttribute('style')
  document.head.innerHTML = ''
})
afterEach(() => vi.restoreAllMocks())

describe('resolution', () => {
  it('reads Light and Dark; anything else is System', () => {
    expect(parseThemeChoice('light')).toBe('light')
    expect(parseThemeChoice('dark')).toBe('dark')
    for (const junk of [null, undefined, '', 'system', 'DARK', 'blue', 1]) expect(parseThemeChoice(junk)).toBe('system')
  })

  it('System follows the OS, an explicit choice wins over it', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })

  it('applies the class and color-scheme on <html>', () => {
    applyTheme(root(), 'dark')
    expect(root().classList.contains('dark')).toBe(true)
    expect(root().style.colorScheme).toBe('dark')
    applyTheme(root(), 'light')
    expect(root().classList.contains('dark')).toBe(false)
    expect(root().style.colorScheme).toBe('light')
  })
})

describe('storage', () => {
  it('stores Light and Dark, and removes the value for System', () => {
    writeThemeChoice(window.localStorage, 'dark')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(readThemeChoice(window.localStorage)).toBe('dark')
    writeThemeChoice(window.localStorage, 'system')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
    expect(window.localStorage.length).toBe(0)
  })

  it('blocked storage is System, and writing to it does not throw', () => {
    const blocked = {
      getItem: () => {
        throw new DOMException('denied', 'SecurityError')
      },
      setItem: () => {
        throw new DOMException('quota', 'QuotaExceededError')
      },
      removeItem: () => {
        throw new DOMException('denied', 'SecurityError')
      },
    }
    expect(readThemeChoice(blocked)).toBe('system')
    expect(() => writeThemeChoice(blocked, 'dark')).not.toThrow()
    expect(readThemeChoice(null)).toBe('system')
  })
})

describe('the store', () => {
  it('starts from the stored choice and applies it once subscribed', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    const store = createThemeStore(env(false).environment)
    expect(store.getSnapshot()).toEqual({ choice: 'dark', resolved: 'dark' })
    const unsubscribe = store.subscribe(() => undefined)
    expect(root().classList.contains('dark')).toBe(true)
    unsubscribe()
  })

  it('setChoice stores, applies and notifies; System clears the storage', () => {
    const store = createThemeStore(env(true).environment)
    const listener = vi.fn()
    store.subscribe(listener)
    expect(store.getSnapshot()).toEqual({ choice: 'system', resolved: 'dark' })

    store.setChoice('light')
    expect(store.getSnapshot()).toEqual({ choice: 'light', resolved: 'light' })
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
    expect(root().classList.contains('dark')).toBe(false)
    expect(root().style.colorScheme).toBe('light')
    expect(listener).toHaveBeenCalledTimes(1)

    store.setChoice('system')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
    expect(root().classList.contains('dark')).toBe(true)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('follows the OS live on System only', () => {
    const { media, environment } = env(false)
    const store = createThemeStore(environment)
    const listener = vi.fn()
    store.subscribe(listener)

    media.set(true)
    expect(store.getSnapshot().resolved).toBe('dark')
    expect(root().classList.contains('dark')).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)

    store.setChoice('light')
    media.set(false)
    media.set(true)
    expect(store.getSnapshot()).toEqual({ choice: 'light', resolved: 'light' })
    expect(root().classList.contains('dark')).toBe(false)
  })

  it('takes the choice made in another tab', () => {
    const store = createThemeStore(env(false).environment)
    const listener = vi.fn()
    store.subscribe(listener)

    otherTabWrites('dark')
    expect(store.getSnapshot()).toEqual({ choice: 'dark', resolved: 'dark' })
    expect(root().classList.contains('dark')).toBe(true)

    otherTabWrites(null) // System there
    expect(store.getSnapshot()).toEqual({ choice: 'system', resolved: 'light' })
    expect(root().classList.contains('dark')).toBe(false)

    // Another key, or the whole storage cleared.
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }))
    expect(store.getSnapshot().choice).toBe('system')
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    expect(store.getSnapshot().choice).toBe('dark')
    expect(listener).toHaveBeenCalledTimes(3)
  })

  it('stops listening when the last subscriber leaves', () => {
    const { media, environment } = env(false)
    const store = createThemeStore(environment)
    const a = store.subscribe(() => undefined)
    const b = store.subscribe(() => undefined)
    expect(media.addEventListener).toHaveBeenCalledTimes(1)
    a()
    expect(media.removeEventListener).not.toHaveBeenCalled()
    b()
    expect(media.removeEventListener).toHaveBeenCalledTimes(1)
    otherTabWrites('dark')
    expect(store.getSnapshot().choice).toBe('system')
  })

  it('keeps the theme-color metas in step: an explicit choice wins over the OS', () => {
    for (const tag of themeMeta().filter((m) => m.name === 'theme-color')) {
      const meta = document.createElement('meta')
      meta.name = tag.name
      meta.setAttribute('media', tag.media!)
      meta.content = tag.content
      document.head.append(meta)
    }
    const contents = () => [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.getAttribute('content'))
    const store = createThemeStore(env(false).environment)
    store.subscribe(() => undefined)
    expect(contents()).toEqual([THEME_COLORS.light, THEME_COLORS.dark])
    store.setChoice('dark')
    expect(contents()).toEqual([THEME_COLORS.dark, THEME_COLORS.dark])
    store.setChoice('light')
    expect(contents()).toEqual([THEME_COLORS.light, THEME_COLORS.light])
    syncThemeColor(document, 'system', 'light')
    expect(contents()).toEqual([THEME_COLORS.light, THEME_COLORS.dark])
  })
})

describe('the head script', () => {
  function runScript({ stored, systemDark }: { stored: string | null; systemDark: boolean }) {
    if (stored !== null) window.localStorage.setItem(THEME_STORAGE_KEY, stored)
    const matchMedia = vi.fn((query: string) => ({ matches: query === DARK_MEDIA_QUERY && systemDark }))
    vi.stubGlobal('matchMedia', matchMedia)
    window.matchMedia = matchMedia as unknown as typeof window.matchMedia
    new Function(THEME_SCRIPT)()
    vi.unstubAllGlobals()
    return { dark: root().classList.contains('dark'), scheme: root().style.colorScheme }
  }

  it.each([
    [null, false, 'light'],
    [null, true, 'dark'],
    ['light', true, 'light'],
    ['dark', false, 'dark'],
    ['junk', true, 'dark'],
  ] as const)('stored %s, OS dark %s: %s, as the store resolves it', (stored, systemDark, expected) => {
    const result = runScript({ stored, systemDark })
    expect(result).toEqual({ dark: expected === 'dark', scheme: expected })
    expect(resolveTheme(parseThemeChoice(stored), systemDark)).toBe(expected)
  })

  it('never throws (storage blocked)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    expect(() => new Function(THEME_SCRIPT)()).not.toThrow()
  })

  it('stays small; its CSP hash is printed for a strict policy', () => {
    expect(THEME_SCRIPT.length).toBeLessThan(400)
    expect(THEME_SCRIPT).not.toMatch(/fetch|XMLHttpRequest|import\(|src=/)
    const hash = createHash('sha256').update(THEME_SCRIPT).digest('base64')
    console.info(`theme script CSP hash: 'sha256-${hash}'`)
  })
})
