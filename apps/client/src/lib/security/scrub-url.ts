import { useEffect, useState } from 'react'

/**
 * Takes one-time secrets (a reset code, a magic-link or newsletter token) out
 * of the address bar once the page has read them (security audit L2): they no
 * longer reach the history, a shared screen, a bookmark or a script that
 * reads `location`. Only the visible URL changes (no navigation, the history
 * entry's state kept); the router may re-read it later, so a page keeps the
 * value it read first (`useOneTimeParam`).
 */
interface ScrubbableWindow {
  location: { href: string }
  history: { state: unknown; replaceState(state: unknown, unused: string, url: string): void }
}

export function scrubUrlParams(win: ScrubbableWindow, names: readonly string[]): void {
  const url = new URL(win.location.href)
  if (!names.some((name) => url.searchParams.has(name))) return
  for (const name of names) url.searchParams.delete(name)
  const query = url.searchParams.toString()
  win.history.replaceState(win.history.state, '', `${url.pathname}${query ? `?${query}` : ''}${url.hash}`)
}

/**
 * A one-time secret from the URL's query (`name`): the value the page was
 * opened with, kept for the page's life, and taken out of the address bar.
 */
export function useOneTimeParam<T>(name: string, value: T): T {
  const [kept] = useState(value)
  useEffect(() => {
    scrubUrlParams(window, [name])
  }, [name])
  return kept
}
