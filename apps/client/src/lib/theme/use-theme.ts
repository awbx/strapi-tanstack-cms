import { useCallback, useSyncExternalStore } from 'react'

import { getThemeStore, SERVER_THEME_STATE, type ThemeChoice, type ThemeState } from './theme'

const noop = () => () => undefined

/**
 * The visitor's theme choice and the theme in effect, and the setter. The
 * server render (and hydration) sees System with no resolved theme; the
 * stored choice follows right after hydration, without a mismatch.
 */
export function useTheme(): ThemeState & { setChoice: (choice: ThemeChoice) => void } {
  const store = getThemeStore()
  const state = useSyncExternalStore(
    store ? store.subscribe : noop,
    () => (store ? store.getSnapshot() : SERVER_THEME_STATE),
    () => SERVER_THEME_STATE,
  )
  const setChoice = useCallback((choice: ThemeChoice) => store?.setChoice(choice), [store])
  return { ...state, setChoice }
}
