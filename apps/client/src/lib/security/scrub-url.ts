import { useEffect } from 'react'

/**
 * Takes one-time secrets (a reset code, a magic-link or newsletter token) out
 * of the address bar once the page has read them (security audit L2): they no
 * longer reach the history, a shared screen, a bookmark or a script that
 * reads `location`. The router keeps the values it parsed; only the visible
 * URL changes (no navigation, the history entry's state kept).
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

/** `scrubUrlParams` once the page is in the browser. */
export function useScrubUrlParams(names: readonly string[]): void {
  useEffect(() => {
    scrubUrlParams(window, names)
    // Once, after the page read its parameters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
