import type { State } from '@formity/react'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { StepperStorage } from '../persistence'

/** Trailing debounce: the flow persists on every keystroke. */
const WRITE_DELAY_MS = 400

export interface PersistedSession {
  /** Bumped by `reset` to remount the flow (`initialState` is only read once). */
  id: number
  state: State | null
  /** A draft was found but written by an older flow version. */
  outdated: boolean
}

interface Options {
  key: string
  storage: StepperStorage
  /** Another tab wrote the same draft; this tab then stops saving. */
  onConflict?: () => void
}

/**
 * The stepper's draft. Read after mount, not while rendering: the page is
 * server-rendered, so `session` is null on the server and the first client
 * render (render a placeholder until it is set).
 */
export function usePersistedState({ key, storage, onConflict }: Options) {
  const [session, setSession] = useState<PersistedSession | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const queued = useRef<State | null>(null)
  // Latched once another tab takes over, so this one never overwrites their newer draft.
  const surrendered = useRef(false)
  const conflict = useRef(onConflict)
  conflict.current = onConflict

  useEffect(() => {
    const result = storage.load(key)
    setSession({ id: 0, state: result.status === 'ok' ? result.state : null, outdated: result.status === 'outdated' })
  }, [key, storage])

  const flush = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    if (!queued.current || surrendered.current) return
    storage.save(key, queued.current)
    queued.current = null
    setSavedAt(Date.now())
  }, [key, storage])

  const save = useCallback(
    (state: State) => {
      if (surrendered.current) return
      queued.current = state
      if (timer.current) return
      timer.current = setTimeout(() => {
        timer.current = null
        flush()
      }, WRITE_DELAY_MS)
    },
    [flush],
  )

  useEffect(() => {
    const stopWatching = storage.watch(key, () => {
      surrendered.current = true
      queued.current = null
      conflict.current?.()
    })
    // A pending write would otherwise be lost on a refresh or tab close.
    window.addEventListener('pagehide', flush)
    return () => {
      stopWatching()
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [key, storage, flush])

  const clear = useCallback(() => {
    queued.current = null
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    storage.clear(key)
  }, [key, storage])

  const reset = useCallback(() => {
    clear()
    surrendered.current = false
    setSession((current) => ({ id: (current?.id ?? 0) + 1, state: null, outdated: false }))
  }, [clear])

  return { session, savedAt, save, clear, reset }
}
