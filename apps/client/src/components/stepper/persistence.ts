import type { State } from '@formity/react'

/** Distinguishes a draft that was rejected from one that simply was not there. */
export type LoadResult = { status: 'empty' } | { status: 'ok'; state: State } | { status: 'outdated'; from: number }

/**
 * Where a stepper keeps its draft. Swap it for session storage, IndexedDB or
 * a draft endpoint; every operation runs in the browser after mount.
 */
export interface StepperStorage {
  load: (key: string) => LoadResult
  save: (key: string, state: State) => void
  clear: (key: string) => void
  /** Notifies when another tab writes the same key, so two tabs do not clobber each other. */
  watch: (key: string, onExternalWrite: () => void) => () => void
}

interface Envelope {
  version: number
  state: State
  /** The writing tab, so a tab ignores the `storage` event of its own write. */
  writer: string
}

const WRITER_ID = Math.random().toString(36).slice(2, 10)

function parseEnvelope(raw: string): Partial<Envelope> | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null ? (parsed as Partial<Envelope>) : null
  } catch {
    return null
  }
}

function isState(value: unknown): value is State {
  return typeof value === 'object' && value !== null && Array.isArray((value as Partial<State>).points) && (value as Partial<State>).memory !== undefined
}

/**
 * A Web Storage backed draft store. `version` is the flow's: bump it when the
 * steps change, since a saved State points into a specific flow; older drafts
 * load as `outdated` (reported, not silently dropped). Storage access can
 * throw (Safari private mode), so every operation degrades to a no-op.
 */
export function createWebStorage(access: () => Storage, version: number): StepperStorage {
  const store = (): Storage | null => {
    try {
      return access()
    } catch {
      return null
    }
  }

  return {
    load: (key) => {
      const raw = store()?.getItem(key)
      if (!raw) return { status: 'empty' }
      const envelope = parseEnvelope(raw)
      if (!envelope || !isState(envelope.state)) return { status: 'empty' }
      if (envelope.version !== version) return { status: 'outdated', from: envelope.version ?? 0 }
      return { status: 'ok', state: envelope.state }
    },
    save: (key, state) => {
      try {
        store()?.setItem(key, JSON.stringify({ version, state, writer: WRITER_ID } satisfies Envelope))
      } catch {
        // Quota exceeded or storage denied: losing the draft beats breaking the form.
      }
    },
    clear: (key) => {
      try {
        store()?.removeItem(key)
      } catch {
        // See save.
      }
    },
    watch: (key, onExternalWrite) => {
      if (typeof window === 'undefined') return () => undefined
      const listener = (event: StorageEvent) => {
        if (event.key !== key || !event.newValue) return
        if (parseEnvelope(event.newValue)?.writer === WRITER_ID) return
        onExternalWrite()
      }
      window.addEventListener('storage', listener)
      return () => window.removeEventListener('storage', listener)
    },
  }
}

export const localStepperStorage = (version: number) => createWebStorage(() => window.localStorage, version)
export const sessionStepperStorage = (version: number) => createWebStorage(() => window.sessionStorage, version)
