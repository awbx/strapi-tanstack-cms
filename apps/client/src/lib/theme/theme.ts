/**
 * The site's colour theme: Light, Dark, or System (the default: the OS
 * setting, `prefers-color-scheme`, followed live).
 *
 * - The dark theme is the `dark` class on <html> (styles.css: the `.dark`
 *   tokens and the `dark:` variant), with `color-scheme` set inline so form
 *   controls and scrollbars match.
 * - The choice is kept in localStorage (`cms_theme`) only when the visitor
 *   picks Light or Dark; System removes it. A setting the visitor asked for
 *   (user-interface customization, WP29 Opinion 04/2012): no consent needed,
 *   like the language (README, Cookie inventory).
 * - The server does not know the theme: the HTML is the same for everyone
 *   (the page cache keeps one copy). THEME_SCRIPT, inline and blocking in
 *   <head>, sets the class before the first paint; the store below takes
 *   over after hydration (OS changes, other tabs).
 */

export type ThemeChoice = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_CHOICES: readonly ThemeChoice[] = ['light', 'dark', 'system']
export const THEME_STORAGE_KEY = 'cms_theme'
export const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)'

/** The page background per theme (styles.css `--background`), for `<meta name="theme-color">`. */
export const THEME_COLORS: Record<ResolvedTheme, string> = { light: '#fcfaf6', dark: '#0b0d14' }

/** A stored value: Light or Dark, anything else (nothing, junk) is System. */
export function parseThemeChoice(value: unknown): ThemeChoice {
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function resolveTheme(choice: ThemeChoice, systemDark: boolean): ResolvedTheme {
  if (choice === 'system') return systemDark ? 'dark' : 'light'
  return choice
}

type ReadableStorage = Pick<Storage, 'getItem'>
type WritableStorage = Pick<Storage, 'setItem' | 'removeItem'>

/** The visitor's stored choice; System when there is none or storage is blocked. */
export function readThemeChoice(storage: ReadableStorage | null | undefined): ThemeChoice {
  try {
    return parseThemeChoice(storage?.getItem(THEME_STORAGE_KEY))
  } catch {
    return 'system'
  }
}

/** Light or Dark is stored; System removes the stored value (nothing is kept for the default). */
export function writeThemeChoice(storage: WritableStorage | null | undefined, choice: ThemeChoice): void {
  try {
    if (choice === 'system') storage?.removeItem(THEME_STORAGE_KEY)
    else storage?.setItem(THEME_STORAGE_KEY, choice)
  } catch {
    // Storage blocked (private mode, quota): the choice lasts for the page view.
  }
}

/** The class and color-scheme on <html>: what THEME_SCRIPT does before the first paint. */
export function applyTheme(root: HTMLElement, theme: ResolvedTheme): void {
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme
}

/**
 * The browser UI colour (`<meta name="theme-color" media=…>`, one per OS
 * scheme): an explicit choice wins over the OS one; System gives each meta its
 * own media's colour back.
 */
export function syncThemeColor(doc: Document, choice: ThemeChoice, theme: ResolvedTheme): void {
  for (const meta of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const own: ResolvedTheme = (meta.getAttribute('media') ?? '').includes('dark') ? 'dark' : 'light'
    meta.setAttribute('content', THEME_COLORS[choice === 'system' ? own : theme])
  }
}

/**
 * The inline <head> script (rendered by SiteHeadContent, before the
 * stylesheet and the body): the same rules as readThemeChoice/resolveTheme/
 * applyTheme, in plain ES5 so it runs before any bundle. Small, no fetch,
 * nothing else. Under a Content-Security-Policy, give it the router's
 * `ssr.nonce` (SiteHeadContent passes it) or allow its hash
 * (`'sha256-…'`, printed by theme.test.ts).
 */
export const THEME_SCRIPT =
  '(function(){try{' +
  `var c=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});` +
  `var d=c==="dark"||(c!=="light"&&window.matchMedia(${JSON.stringify(DARK_MEDIA_QUERY)}).matches);` +
  'var r=document.documentElement;' +
  'r.classList.toggle("dark",d);' +
  'r.style.colorScheme=d?"dark":"light"' +
  '}catch(e){}})()'

export interface ThemeState {
  choice: ThemeChoice
  /** null on the server: the theme is only known in the browser. */
  resolved: ResolvedTheme | null
}

export const SERVER_THEME_STATE: ThemeState = { choice: 'system', resolved: null }

export interface ThemeEnvironment {
  storage: (ReadableStorage & WritableStorage) | null
  media: Pick<MediaQueryList, 'matches' | 'addEventListener' | 'removeEventListener'>
  document: Document
  /** Where `storage` events arrive (the window). */
  events: Pick<Window, 'addEventListener' | 'removeEventListener'>
}

export interface ThemeStore {
  getSnapshot(): ThemeState
  subscribe(listener: () => void): () => void
  setChoice(choice: ThemeChoice): void
}

/**
 * The browser's theme state, for useSyncExternalStore. While anything is
 * subscribed it follows the OS setting (on System) and the choice made in
 * another tab (the `storage` event), and keeps <html> and the theme-color
 * metas in step.
 */
export function createThemeStore(env: ThemeEnvironment): ThemeStore {
  const listeners = new Set<() => void>()
  const compute = (choice: ThemeChoice): ThemeState => ({ choice, resolved: resolveTheme(choice, env.media.matches) })
  let state = compute(readThemeChoice(env.storage))

  const update = (next: ThemeState) => {
    const changed = next.choice !== state.choice || next.resolved !== state.resolved
    state = next
    applyTheme(env.document.documentElement, next.resolved ?? 'light')
    syncThemeColor(env.document, next.choice, next.resolved ?? 'light')
    if (changed) for (const listener of listeners) listener()
  }

  const onSystemChange = () => update(compute(state.choice))
  const onStorage = (event: StorageEvent) => {
    // key null: the whole storage was cleared.
    if (event.key === THEME_STORAGE_KEY || event.key === null) update(compute(readThemeChoice(env.storage)))
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      if (listeners.size === 0) {
        env.media.addEventListener('change', onSystemChange)
        env.events.addEventListener('storage', onStorage)
        // What changed between the head script and now (another tab, the OS).
        update(compute(readThemeChoice(env.storage)))
      }
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) {
          env.media.removeEventListener('change', onSystemChange)
          env.events.removeEventListener('storage', onStorage)
        }
      }
    },
    setChoice(choice) {
      writeThemeChoice(env.storage, choice)
      update(compute(choice))
    },
  }
}

let browserStore: ThemeStore | null = null

/** The page's store (one per document), or null on the server. */
export function getThemeStore(): ThemeStore | null {
  if (typeof window === 'undefined') return null
  if (!browserStore) {
    let storage: ThemeEnvironment['storage'] = null
    try {
      storage = window.localStorage
    } catch {
      // Blocked storage: the choice lasts for the page view.
    }
    browserStore = createThemeStore({ storage, media: window.matchMedia(DARK_MEDIA_QUERY), document, events: window })
  }
  return browserStore
}
